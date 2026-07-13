import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  distributionReleasePlanSchema,
  securityHardeningReportSchema,
  securityThreatModelSchema,
  type SecurityHardeningReport,
  type SecurityThreatModel,
} from '@pcb/contracts';
import type { AssetReaderPort } from '../ports/asset-reader-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

type Finding = SecurityHardeningReport['findings'][number];

export class SecurityHardeningService {
  public constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly assets: AssetReaderPort,
  ) {}

  public async validate(threatModelPath: string): Promise<SecurityHardeningReport> {
    const model = await this.loadThreatModel(threatModelPath);
    const findings: Finding[] = [];
    for (const container of model.containers) {
      for (const path of [container.composePath, container.dockerfilePath])
        if (!(await this.assets.exists(path)))
          findings.push(error('SECURITY_CONTAINER_EVIDENCE_MISSING', path));
      if (container.publicPorts.length > 0)
        findings.push({
          code: 'SECURITY_PUBLIC_CONTAINER_PORT',
          severity: 'error',
          message: `${container.service} exposes public ports by default.`,
          reference: container.service,
          remediation:
            'Bind browser or IPC services to 127.0.0.1 and require explicit auth for remote access.',
        });
      if (
        container.service === model.browserGui.composeService &&
        container.networkMode !== 'localhost-only'
      )
        findings.push({
          code: 'SECURITY_BROWSER_GUI_NOT_LOCALHOST_ONLY',
          severity: 'error',
          message: 'Browser KiCad GUI service must be local-only by default.',
          reference: container.service,
          remediation: 'Use localhost port binding and document remote access as opt-in with auth.',
        });
    }
    if (!(await this.assets.exists(model.releasePlanPath)))
      findings.push(error('SECURITY_RELEASE_PLAN_MISSING', model.releasePlanPath));
    else {
      try {
        const releasePlan = distributionReleasePlanSchema.parse(
          await this.documents.load(model.releasePlanPath),
        );
        for (const kind of ['checksum', 'sbom', 'provenance', 'container-image'] as const)
          if (!releasePlan.artifacts.some((artifact) => artifact.kind === kind))
            findings.push({
              code: 'SECURITY_RELEASE_GATE_MISSING_ARTIFACT',
              severity: 'error',
              message: `Release plan is missing ${kind} gating evidence.`,
              reference: model.releasePlanPath,
              remediation:
                'Add checksum, SBOM, provenance, and container image evidence to the release plan.',
            });
      } catch {
        findings.push({
          code: 'SECURITY_RELEASE_PLAN_INVALID',
          severity: 'error',
          message: `Release plan ${model.releasePlanPath} could not be validated.`,
          reference: model.releasePlanPath,
          remediation: 'Fix the distribution release plan schema and evidence before release.',
        });
      }
    }
    if (model.abuseCases.length < 5)
      findings.push({
        code: 'SECURITY_ABUSE_CASE_COVERAGE_LOW',
        severity: 'error',
        message: 'Threat model must cover at least five abuse cases.',
        remediation:
          'Cover files, paths, subprocesses, containers, MCP, IPC tokens, and supply chain.',
      });
    if (!model.abuseCases.some((item) => item.threat.toLowerCase().includes('mcp')))
      findings.push(error('SECURITY_MCP_ABUSE_CASE_MISSING', 'abuseCases'));
    if (!model.abuseCases.some((item) => item.threat.toLowerCase().includes('token')))
      findings.push(error('SECURITY_TOKEN_ABUSE_CASE_MISSING', 'abuseCases'));
    const failed = findings.filter((finding) => finding.severity === 'error').length;
    const base = {
      schemaVersion: '1.0' as const,
      sourceRevision: model.sourceRevision,
      passed: failed === 0,
      summary: {
        abuseCases: model.abuseCases.length,
        containers: model.containers.length,
        failed,
      },
      remoteMcpEnabled: false as const,
      findings: findings.sort((a, b) => a.code.localeCompare(b.code)),
    };
    return securityHardeningReportSchema.parse({
      ...base,
      reportHash: `sha256:${hash(canonical(base))}`,
    });
  }

  private async loadThreatModel(path: string): Promise<SecurityThreatModel> {
    try {
      return securityThreatModelSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Security threat model is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

function error(code: string, reference: string): Finding {
  return {
    code,
    severity: 'error',
    message: `${reference} is missing or does not satisfy security policy.`,
    reference,
    remediation: 'Restore the reviewed evidence or update the security manifest.',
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
