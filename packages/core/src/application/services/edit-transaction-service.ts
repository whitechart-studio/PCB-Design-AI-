import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  editRecoveryResultSchema,
  editTransactionPlanSchema,
  editTransactionResultSchema,
  editTransactionSpecificationSchema,
  type EditTransactionPlan,
  type EditTransactionSpecification,
} from '@pcb/contracts';
import type { EditTransactionPort } from '../ports/edit-transaction-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

export class EditTransactionService {
  public constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly transactions: EditTransactionPort,
  ) {}

  public async preview(specificationPath: string): Promise<EditTransactionPlan> {
    const specification = await this.load(specificationPath);
    return await this.previewSpecification(specification);
  }

  private async previewSpecification(
    specification: EditTransactionSpecification,
  ): Promise<EditTransactionPlan> {
    const [before, proposed] = await Promise.all([
      this.transactions.inspect(specification.operation.targetPath),
      this.transactions.inspect(specification.operation.sourcePath),
    ]);
    if (before.sha256 !== specification.operation.expectedTargetHash)
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        'Edit target changed since the transaction specification was reviewed.',
        'Regenerate and review the transaction preview.',
      );
    const base = {
      schemaVersion: '1.0' as const,
      transactionId: specification.transactionId,
      idempotencyKey: specification.idempotencyKey,
      actor: specification.actor,
      sourceRevision: specification.sourceRevision,
      toolVersion: specification.toolVersion,
      operation: specification.operation.kind,
      targetPath: specification.operation.targetPath,
      sourcePath: specification.operation.sourcePath,
      beforeHash: before.sha256,
      proposedHash: proposed.sha256,
      beforeBytes: before.bytes,
      proposedBytes: proposed.bytes,
      validation: specification.operation.validation,
      approvalRequired: true as const,
    };
    return editTransactionPlanSchema.parse({
      ...base,
      planHash: `sha256:${hash(canonical(base))}`,
    });
  }

  public async apply(
    specificationPath: string,
    approval: { planHash: string; approvedBy: string },
  ) {
    if (!approval.approvedBy.trim())
      throw new PcbError('INVALID_REQUEST', 'approvedBy is required for edit authorization.');
    const specification = await this.load(specificationPath);
    const committed = await this.transactions.getCommitted(specification.transactionId);
    if (committed) {
      if (
        approval.planHash !== committed.plan.planHash ||
        !matchesSpecification(committed.plan, specification)
      )
        throw new PcbError(
          'INVALID_REQUEST',
          'Committed transaction replay does not match the approved specification and plan.',
        );
      const [target, source] = await Promise.all([
        this.transactions.inspect(committed.plan.targetPath),
        this.transactions.inspect(committed.plan.sourcePath),
      ]);
      if (
        target.sha256 !== committed.result.afterHash ||
        source.sha256 !== committed.plan.proposedHash
      )
        throw new PcbError(
          'ENGINEERING_VALIDATION_FAILED',
          'Committed transaction artifacts changed after apply.',
        );
      return this.result(committed.plan, committed.result, approval.approvedBy);
    }
    const plan = await this.previewSpecification(specification);
    if (approval.planHash !== plan.planHash)
      throw new PcbError(
        'INVALID_REQUEST',
        'Approval does not match the current transaction plan.',
        'Preview again and approve the exact returned planHash.',
      );
    const applied = await this.transactions.apply(plan);
    return this.result(plan, applied, approval.approvedBy);
  }

  private result(
    plan: EditTransactionPlan,
    applied: Awaited<ReturnType<EditTransactionPort['apply']>>,
    approvedBy: string,
  ) {
    const auditBase = {
      eventId: `edit:${hash(`${plan.idempotencyKey}:${plan.planHash}`).slice(0, 24)}`,
      actor: plan.actor,
      approvedBy,
      sourceRevision: plan.sourceRevision,
      toolVersion: plan.toolVersion,
      transactionId: plan.transactionId,
      planHash: plan.planHash,
      beforeHash: applied.beforeHash,
      afterHash: applied.afterHash,
      status: applied.status,
    };
    return editTransactionResultSchema.parse({
      schemaVersion: '1.0',
      transactionId: plan.transactionId,
      idempotencyKey: plan.idempotencyKey,
      status: applied.status,
      planHash: plan.planHash,
      beforeHash: applied.beforeHash,
      afterHash: applied.afterHash,
      validation: applied.validation,
      idempotentReplay: applied.idempotentReplay,
      recoveryJournal: applied.recoveryJournal,
      audit: {
        eventId: auditBase.eventId,
        actor: plan.actor,
        approvedBy,
        sourceRevision: plan.sourceRevision,
        toolVersion: plan.toolVersion,
        eventHash: `sha256:${hash(canonical(auditBase))}`,
      },
    });
  }

  public async recover(transactionId: string) {
    return editRecoveryResultSchema.parse(await this.transactions.recover(transactionId));
  }

  private async load(path: string): Promise<EditTransactionSpecification> {
    try {
      return editTransactionSpecificationSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Edit transaction specification is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

function matchesSpecification(
  plan: EditTransactionPlan,
  specification: EditTransactionSpecification,
): boolean {
  return (
    plan.transactionId === specification.transactionId &&
    plan.idempotencyKey === specification.idempotencyKey &&
    plan.actor === specification.actor &&
    plan.sourceRevision === specification.sourceRevision &&
    plan.toolVersion === specification.toolVersion &&
    plan.operation === specification.operation.kind &&
    plan.targetPath === specification.operation.targetPath &&
    plan.sourcePath === specification.operation.sourcePath &&
    plan.beforeHash === specification.operation.expectedTargetHash &&
    plan.validation === specification.operation.validation
  );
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
