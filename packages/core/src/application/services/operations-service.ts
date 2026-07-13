import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { ZodError } from 'zod';
import {
  distributionReleasePlanSchema,
  distributionReleaseReportSchema,
  operationsDiagnosticsReportSchema,
  operationsDiagnosticsRequestSchema,
  type DistributionReleasePlan,
  type DistributionReleaseReport,
  type OperationsDiagnosticsReport,
  type OperationsDiagnosticsRequest,
} from '@pcb/contracts';
import type { AssetReaderPort } from '../ports/asset-reader-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

type Finding = OperationsDiagnosticsReport['findings'][number];
type PackageManifest = {
  name?: unknown;
  version?: unknown;
  private?: unknown;
  bin?: unknown;
};

export class OperationsService {
  public constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly assets: AssetReaderPort,
    private readonly environment: Record<string, string | undefined> = process.env,
  ) {}

  public async diagnostics(
    request: Partial<OperationsDiagnosticsRequest> = {},
  ): Promise<OperationsDiagnosticsReport> {
    const started = performance.now();
    const input = operationsDiagnosticsRequestSchema.parse({
      schemaVersion: '1.0',
      packageManifests: ['package.json', 'apps/cli/package.json', 'apps/mcp-server/package.json'],
      ...request,
    });
    const findings: Finding[] = [];
    const packages = [];
    for (const manifestPath of input.packageManifests) {
      try {
        const manifest = (await this.documents.load(manifestPath)) as PackageManifest;
        packages.push({
          name: requiredString(manifest.name, manifestPath, 'name'),
          version: requiredString(manifest.version, manifestPath, 'version'),
          private: typeof manifest.private === 'boolean' ? manifest.private : false,
          bins: binNames(manifest.bin),
          manifestPath,
        });
      } catch {
        findings.push({
          code: 'OPERATIONS_PACKAGE_MANIFEST_UNREADABLE',
          severity: 'error',
          message: `${manifestPath} could not be loaded for diagnostics.`,
          reference: manifestPath,
          remediation: 'Restore the package manifest or update the diagnostics request.',
        });
      }
    }
    const durationMs = Math.max(0, Math.round(performance.now() - started));
    const base = {
      schemaVersion: '1.0' as const,
      correlationId: input.correlationId,
      stdoutPolicy: 'mcp-stdio-protocol-clean' as const,
      redactionPolicy: 'secret-and-path-values-redacted' as const,
      runtime: {
        node: process.versions.node,
        platform: process.platform,
        architecture: process.arch,
        cwd: '[redacted-workspace]' as const,
      },
      packages: packages.sort((a, b) => a.manifestPath.localeCompare(b.manifestPath)),
      environment: input.environmentKeys
        .sort()
        .map((key) => redactEnvironment(key, this.environment[key])),
      timings: [{ operation: 'operations.diagnostics.collect', durationMs }],
      findings: findings.sort((a, b) => a.code.localeCompare(b.code)),
    };
    return operationsDiagnosticsReportSchema.parse({
      ...base,
      reportHash: `sha256:${hash(canonical({ ...base, timings: [] }))}`,
    });
  }

  public async releasePlan(path: string): Promise<DistributionReleaseReport> {
    const plan = await this.loadPlan(path);
    const findings: Finding[] = [];
    for (const item of [
      ...plan.packages.map((pkg) => pkg.manifestPath),
      ...plan.artifacts.map((artifact) => artifact.path),
      plan.rollback.procedurePath,
      plan.automation.workflowPath,
    ])
      if (!(await this.assets.exists(item)))
        findings.push({
          code: 'DISTRIBUTION_RELEASE_EVIDENCE_MISSING',
          severity: 'error',
          message: `${item} is missing from the release plan evidence.`,
          reference: item,
          remediation: 'Generate and review the artifact or update the release plan path.',
        });
    if (!plan.automation.permissions.every((permission) => permission === 'contents:read'))
      findings.push({
        code: 'DISTRIBUTION_RELEASE_PERMISSION_TOO_BROAD',
        severity: 'error',
        message: 'Release automation permissions exceed the least-privilege policy.',
        remediation:
          'Use read-only verification permissions until publish credentials are isolated.',
      });
    if (!plan.smokeTests.some((test) => test.includes('pcb --help')))
      findings.push({
        code: 'DISTRIBUTION_RELEASE_CLI_SMOKE_MISSING',
        severity: 'error',
        message: 'Fresh-machine CLI smoke test is missing.',
        remediation: 'Add a smoke test that invokes the packaged pcb binary.',
      });
    if (!plan.smokeTests.some((test) => test.includes('pcb-mcp')))
      findings.push({
        code: 'DISTRIBUTION_RELEASE_MCP_SMOKE_MISSING',
        severity: 'error',
        message: 'Fresh-machine MCP smoke test is missing.',
        remediation: 'Add a smoke test that starts the packaged pcb-mcp binary.',
      });
    const failed = findings.filter((finding) => finding.severity === 'error').length;
    const base = {
      schemaVersion: '1.0' as const,
      releaseId: plan.releaseId,
      version: plan.version,
      sourceRevision: plan.sourceRevision,
      passed: failed === 0,
      summary: {
        packages: plan.packages.length,
        artifacts: plan.artifacts.length,
        smokeTests: plan.smokeTests.length,
        failed,
      },
      findings: findings.sort((a, b) => a.code.localeCompare(b.code)),
      reproducible: plan.artifacts.every((artifact) => artifact.reproducible),
      provenanceComplete: ['checksum', 'sbom', 'provenance'].every((kind) =>
        plan.artifacts.some((artifact) => artifact.kind === kind),
      ),
    };
    return distributionReleaseReportSchema.parse({
      ...base,
      reportHash: `sha256:${hash(canonical(base))}`,
    });
  }

  private async loadPlan(path: string): Promise<DistributionReleasePlan> {
    try {
      return distributionReleasePlanSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Distribution release plan is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

function requiredString(value: unknown, manifestPath: string, field: string): string {
  if (typeof value === 'string' && value.length > 0) return value;
  throw new PcbError('INVALID_REQUEST', `${manifestPath} is missing package ${field}.`);
}

function binNames(bin: unknown): string[] {
  if (typeof bin === 'string') return ['default'];
  if (!bin || typeof bin !== 'object') return [];
  return Object.keys(bin).sort();
}

function redactEnvironment(key: string, value: string | undefined) {
  const secret = /(TOKEN|SECRET|PASSWORD|KEY|CREDENTIAL|AUTH)/i.test(key);
  const pathLike = /(PATH|HOME|DIR|ROOT|PWD|WORKSPACE)/i.test(key);
  return {
    key,
    value: secret
      ? '[redacted-secret]'
      : pathLike
        ? '[redacted-path]'
        : value
          ? '[set]'
          : '[unset]',
    redacted: secret || pathLike,
  };
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
