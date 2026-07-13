import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  performanceBudgetSuiteSchema,
  qualityFixtureMatrixSchema,
  qualityGateReportSchema,
  referenceDesignManifestSchema,
  type PerformanceBudgetSuite,
  type QualityGateReport,
  type QualityFixtureMatrix,
  type ReferenceDesignManifest,
} from '@pcb/contracts';
import type { AssetReaderPort } from '../ports/asset-reader-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

type Finding = QualityGateReport['findings'][number];

export class QualityGateService {
  public constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly assets: AssetReaderPort,
  ) {}

  public async fixtureMatrix(path: string): Promise<QualityGateReport> {
    const matrix = await this.load(path, qualityFixtureMatrixSchema, 'quality fixture matrix');
    const findings: Finding[] = [];
    if (!(await this.assets.exists(matrix.docker.composeFile)))
      findings.push(error('QUALITY_DOCKER_COMPOSE_MISSING', matrix.docker.composeFile));
    for (const fixture of matrix.fixtures) {
      if (!(await this.assets.exists(fixture.path)))
        findings.push(error('QUALITY_FIXTURE_MISSING', fixture.path));
      if (fixture.platform === 'container' && !matrix.docker.reproducible)
        findings.push(error('QUALITY_CONTAINER_NOT_REPRODUCIBLE', fixture.id));
      for (const check of fixture.driftChecks)
        if (!check.includes(fixture.path))
          findings.push({
            code: 'QUALITY_DRIFT_CHECK_UNSCOPED',
            severity: 'error',
            message: `Drift check for ${fixture.id} does not name the fixture path.`,
            reference: fixture.id,
            remediation:
              'Bind every drift check to its fixture path so parser/export drift is attributable.',
          });
    }
    return report('fixture-matrix', matrix.sourceRevision, matrix.fixtures.length, findings);
  }

  public async referenceDesign(path: string): Promise<QualityGateReport> {
    const manifest = await this.load(
      path,
      referenceDesignManifestSchema,
      'reference design manifest',
    );
    const findings: Finding[] = [];
    for (const item of [
      manifest.specificationPath,
      manifest.finalPackagePath,
      manifest.traceabilityReportPath,
      ...manifest.stages.map((stage) => stage.evidencePath),
    ])
      if (!(await this.assets.exists(item)))
        findings.push(error('QUALITY_REFERENCE_MISSING', item));
    const commands = new Set(manifest.stages.map((stage) => stage.command));
    if (commands.size !== manifest.stages.length)
      findings.push({
        code: 'QUALITY_REFERENCE_DUPLICATE_COMMAND',
        severity: 'error',
        message: 'Reference workflow stages must have unique commands.',
        remediation: 'Use one explicit CLI command per lifecycle stage.',
      });
    return report('reference-design', manifest.sourceRevision, manifest.stages.length, findings);
  }

  public async performanceBudgets(path: string): Promise<QualityGateReport> {
    const suite = await this.load(path, performanceBudgetSuiteSchema, 'performance budget suite');
    const findings: Finding[] = [];
    if (!(await this.assets.exists(suite.environment.fixturePath)))
      findings.push(error('QUALITY_PERFORMANCE_FIXTURE_MISSING', suite.environment.fixturePath));
    const budgets = new Map(suite.budgets.map((budget) => [budget.id, budget]));
    for (const result of suite.latestResults) {
      const budget = budgets.get(result.budgetId);
      if (!budget) {
        findings.push(error('QUALITY_PERFORMANCE_UNKNOWN_BUDGET', result.budgetId));
        continue;
      }
      if (result.durationMs > budget.maxDurationMs)
        findings.push({
          code: 'QUALITY_PERFORMANCE_DURATION_REGRESSION',
          severity: 'error',
          message: `${budget.id} took ${result.durationMs} ms; budget is ${budget.maxDurationMs} ms.`,
          reference: budget.id,
          remediation:
            'Investigate parser/export/query changes or raise the reviewed budget with evidence.',
        });
      if (result.memoryMb > budget.maxMemoryMb)
        findings.push({
          code: 'QUALITY_PERFORMANCE_MEMORY_REGRESSION',
          severity: 'error',
          message: `${budget.id} used ${result.memoryMb} MB; budget is ${budget.maxMemoryMb} MB.`,
          reference: budget.id,
          remediation: 'Reduce retained models or raise the reviewed budget with evidence.',
        });
      if (
        budget.operation === 'cancellation' &&
        (result.cancelledWithinMs ?? Number.POSITIVE_INFINITY) > budget.maxDurationMs
      )
        findings.push({
          code: 'QUALITY_CANCELLATION_REGRESSION',
          severity: 'error',
          message: `${budget.id} cancellation exceeded ${budget.maxDurationMs} ms.`,
          reference: budget.id,
          remediation: 'Keep cancellation checks outside long synchronous loops.',
        });
    }
    return report('performance-budgets', suite.sourceRevision, suite.budgets.length, findings);
  }

  private async load<
    T extends QualityFixtureMatrix | ReferenceDesignManifest | PerformanceBudgetSuite,
  >(path: string, schema: { parse(value: unknown): T }, label: string): Promise<T> {
    try {
      return schema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `${label} is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

function report(
  gate: QualityGateReport['gate'],
  sourceRevision: string,
  checked: number,
  findings: Finding[],
): QualityGateReport {
  const failed = findings.filter((finding) => finding.severity === 'error').length;
  const base = {
    schemaVersion: '1.0' as const,
    gate,
    sourceRevision,
    passed: failed === 0,
    summary: { checked, failed },
    findings: findings.sort((a, b) => a.code.localeCompare(b.code)),
  };
  return qualityGateReportSchema.parse({ ...base, reportHash: `sha256:${hash(canonical(base))}` });
}

function error(code: string, reference: string): Finding {
  return {
    code,
    severity: 'error',
    message: `${reference} is missing or unavailable.`,
    reference,
    remediation: 'Regenerate the reviewed fixture/evidence or update the manifest path.',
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
