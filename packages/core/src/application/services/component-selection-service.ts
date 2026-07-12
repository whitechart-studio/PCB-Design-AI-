import { ZodError } from 'zod';
import {
  approvedPartSchema,
  componentSelectionRequestSchema,
  componentSelectionResultSchema,
  type ApprovedPart,
  type ComponentSelectionRequest,
  type ComponentSelectionResult,
} from '@pcb/contracts';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

type Candidate = ComponentSelectionRequest['candidates'][number];
type Constraint = ComponentSelectionRequest['constraints'][number];

export class ComponentSelectionService {
  public constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  public async rank(requestPath: string): Promise<ComponentSelectionResult> {
    const request = await this.loadRequest(requestPath);
    const evaluatedAt = this.now();
    const evaluations = await Promise.all(
      request.candidates.map(async (candidate) =>
        this.evaluate(
          request,
          candidate,
          approvedPartSchema.parse(await this.documents.load(candidate.componentPath)),
          evaluatedAt,
        ),
      ),
    );
    evaluations.sort(
      (left, right) =>
        Number(right.eligible) - Number(left.eligible) ||
        right.score - left.score ||
        left.totalCost - right.totalCost ||
        left.componentId.localeCompare(right.componentId),
    );
    return componentSelectionResultSchema.parse({
      schemaVersion: '1.0',
      requestId: request.id,
      evaluatedAt: evaluatedAt.toISOString(),
      ranking: evaluations.map((evaluation, index) => ({ ...evaluation, rank: index + 1 })),
    });
  }

  private evaluate(
    request: ComponentSelectionRequest,
    candidate: Candidate,
    part: ApprovedPart,
    evaluatedAt: Date,
  ): Omit<ComponentSelectionResult['ranking'][number], 'rank'> {
    const evidence = [...candidate.supplyEvidence].sort((a, b) =>
      b.observedAt.localeCompare(a.observedAt),
    )[0]!;
    const evidenceAgeDays = Math.max(
      0,
      (evaluatedAt.getTime() - new Date(evidence.observedAt).getTime()) / 86_400_000,
    );
    const findings: ComponentSelectionResult['ranking'][number]['findings'] = [];
    if (evidenceAgeDays > request.maximumEvidenceAgeDays)
      findings.push({
        code: 'SUPPLY_EVIDENCE_STALE',
        severity: 'warning',
        message: `${part.internalPartNumber} supply evidence is ${evidenceAgeDays.toFixed(1)} days old.`,
        evidenceIds: [evidence.sourceId],
        remediation: 'Refresh distributor stock, price, MOQ, and lead-time evidence.',
      });
    if (evidence.currency !== request.currency)
      findings.push({
        code: 'CURRENCY_MISMATCH',
        severity: 'error',
        message: `${evidence.currency} evidence cannot be compared with ${request.currency} without an approved exchange rate.`,
        evidenceIds: [evidence.sourceId],
        remediation: 'Provide price evidence in the selection currency.',
      });
    if (part.lifecycle !== 'active')
      findings.push({
        code: 'LIFECYCLE_RISK',
        severity: part.lifecycle === 'obsolete' ? 'error' : 'warning',
        message: `${part.internalPartNumber} lifecycle is ${part.lifecycle}.`,
        evidenceIds: [part.datasheetSourceId],
        remediation: 'Select an active part or approve a lifecycle-risk exception.',
      });

    const scoreBreakdown = request.constraints.map((constraint) => {
      const actual = resolveField(part, candidate, evidence, constraint.field);
      const passed = compare(actual, constraint);
      if (!passed && constraint.hard)
        findings.push({
          code: 'HARD_CONSTRAINT_FAILED',
          severity: 'error',
          message: `${constraint.id} failed for ${part.internalPartNumber}; actual=${format(actual)}.`,
          evidenceIds: evidenceIds(part, evidence, constraint.field),
          remediation: `Choose a compliant candidate; hard constraint ${constraint.id} cannot be overridden by score.`,
        });
      return {
        constraintId: constraint.id,
        passed,
        hard: constraint.hard,
        weight: constraint.weight,
        contribution: passed ? constraint.weight : 0,
        actual,
        expected: constraint.value,
        explanation: `${constraint.field} ${constraint.operator} ${format(constraint.value)}; actual ${format(actual)}; ${passed ? 'passed' : 'failed'}.`,
      };
    });
    const totalWeight = scoreBreakdown.reduce((sum, item) => sum + item.weight, 0);
    const score = Number(
      (
        (scoreBreakdown.reduce((sum, item) => sum + item.contribution, 0) / totalWeight) *
        100
      ).toFixed(4),
    );
    const eligible = !findings.some((finding) => finding.severity === 'error');
    return {
      componentId: part.id,
      internalPartNumber: part.internalPartNumber,
      eligible,
      score,
      scoreBreakdown,
      findings,
      evidenceAgeDays: Number(evidenceAgeDays.toFixed(4)),
      totalCost: Number(
        (
          evidence.unitCost * Math.max(request.targetQuantity, evidence.minimumOrderQuantity)
        ).toFixed(4),
      ),
      currency: request.currency,
    };
  }

  private async loadRequest(path: string): Promise<ComponentSelectionRequest> {
    try {
      return componentSelectionRequestSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Component selection request is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

function resolveField(
  part: ApprovedPart,
  candidate: Candidate,
  evidence: Candidate['supplyEvidence'][number],
  field: string,
): number | string | string[] | null {
  if (field.startsWith('rating.')) return part.ratings[field.slice(7)]?.value ?? null;
  if (field === 'package.widthMm') return candidate.package.widthMm;
  if (field === 'package.heightMm') return candidate.package.heightMm;
  if (field === 'package.maxPowerW') return candidate.package.maxPowerW;
  if (field === 'lifecycle.years') return candidate.lifecycleYears;
  if (field === 'lifecycle.state') return part.lifecycle;
  if (field === 'supply.stock') return evidence.stock;
  if (field === 'supply.unitCost') return evidence.unitCost;
  if (field === 'supply.leadTimeDays') return evidence.leadTimeDays;
  if (field === 'manufacturer.name') return part.manufacturer.name;
  return null;
}
function compare(actual: number | string | string[] | null, constraint: Constraint): boolean {
  if (actual === null) return false;
  if (constraint.operator === 'one-of')
    return (
      Array.isArray(constraint.value) &&
      typeof actual === 'string' &&
      constraint.value.includes(actual)
    );
  if (constraint.operator === 'equal') return actual === constraint.value;
  return (
    typeof actual === 'number' &&
    typeof constraint.value === 'number' &&
    (constraint.operator === 'minimum' ? actual >= constraint.value : actual <= constraint.value)
  );
}
function evidenceIds(
  part: ApprovedPart,
  evidence: Candidate['supplyEvidence'][number],
  field: string,
): string[] {
  return field.startsWith('supply.')
    ? [evidence.sourceId]
    : field.startsWith('rating.') || field.startsWith('lifecycle.')
      ? [part.datasheetSourceId]
      : [part.assets.footprint.validationManifestId];
}
function format(value: number | string | string[] | null): string {
  return value === null ? 'missing' : Array.isArray(value) ? value.join(', ') : String(value);
}
