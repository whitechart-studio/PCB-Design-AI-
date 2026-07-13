import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  guardedEditPlanSchema,
  guardedEditRequestSchema,
  guardedEditResultSchema,
  type GuardedEditPlan,
  type GuardedEditRequest,
  type GuardedEditResult,
} from '@pcb/contracts';
import type { KicadIpcPort } from '../ports/kicad-ipc-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

export class GuardedEditService {
  private readonly completed = new Map<string, GuardedEditResult>();

  public constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly ipc: KicadIpcPort,
    private readonly toolVersion = '0.1.0',
  ) {}

  public async discover(
    request: {
      instanceId?: string;
      projectPath?: string;
      token?: string;
    } = {},
  ) {
    return this.ipc.discover(request);
  }

  public async preview(requestPath: string): Promise<GuardedEditPlan> {
    const request = await this.loadRequest(requestPath);
    const selectedInstanceId = await this.selectInstance(request);
    const base = {
      schemaVersion: '1.0' as const,
      transactionId: request.transactionId,
      target: request.target,
      selectedInstanceId,
      approved: request.approval.approved,
      operations: request.operations,
      noMutationBeforeApproval: true as const,
      crashRecovery: {
        strategy: 'rollback-from-snapshot' as const,
        snapshotRequired: true as const,
      },
      idempotencyKey: request.idempotencyKey,
      sourceRevision: request.sourceRevision,
    };
    return guardedEditPlanSchema.parse({ ...base, planHash: `sha256:${hash(canonical(base))}` });
  }

  public async apply(requestPath: string): Promise<GuardedEditResult> {
    const request = await this.loadRequest(requestPath);
    if (!request.approval.approved)
      throw new PcbError(
        'INVALID_REQUEST',
        'Guarded edit request is not approved.',
        'Run preview, review the plan, and set approval.approved to true before applying.',
      );
    const replay = this.completed.get(request.idempotencyKey);
    if (replay) return { ...replay, phase: 'replayed' };

    const selectedInstanceId = await this.selectInstance(request);
    await this.ipc.negotiate(selectedInstanceId, request.ipc.timeoutMs);
    if (this.ipc.executeTransaction) {
      const transaction = await this.ipc.executeTransaction(
        selectedInstanceId,
        request.target.path,
        request.operations,
        request.idempotencyKey,
        request.ipc.timeoutMs,
      );
      if (!transaction.validation.passed)
        return this.finish(request, selectedInstanceId, transaction.snapshotRef, {
          phase: 'rolled-back',
          applied: false,
          validationPassed: false,
          rolledBack: transaction.rolledBack,
          findings: transaction.validation.findings,
        });
      const result = this.finish(request, selectedInstanceId, transaction.snapshotRef, {
        phase: 'applied',
        applied: true,
        validationPassed: true,
        rolledBack: false,
        findings: transaction.validation.findings,
      });
      this.completed.set(request.idempotencyKey, result);
      return result;
    }
    const snapshot = await this.ipc.snapshot(selectedInstanceId, request.target.path);
    await this.ipc.applyOperations(
      selectedInstanceId,
      request.target.path,
      request.operations,
      request.idempotencyKey,
    );
    const validation = await this.ipc.validate(selectedInstanceId, request.target.path);
    if (!validation.passed) {
      await this.ipc.rollback(selectedInstanceId, snapshot.snapshotRef);
      return this.finish(request, selectedInstanceId, snapshot.snapshotRef, {
        phase: 'rolled-back',
        applied: false,
        validationPassed: false,
        rolledBack: true,
        findings: validation.findings,
      });
    }
    const result = this.finish(request, selectedInstanceId, snapshot.snapshotRef, {
      phase: 'applied',
      applied: true,
      validationPassed: true,
      rolledBack: false,
      findings: validation.findings,
    });
    this.completed.set(request.idempotencyKey, result);
    return result;
  }

  private async selectInstance(request: GuardedEditRequest): Promise<string> {
    const discovery = await this.ipc.discover({
      ...(request.ipc.instanceId ? { instanceId: request.ipc.instanceId } : {}),
      ...(request.ipc.projectPath ? { projectPath: request.ipc.projectPath } : {}),
      ...(request.ipc.token ? { token: request.ipc.token } : {}),
    });
    const matching = request.ipc.instanceId
      ? discovery.instances.filter((instance) => instance.id === request.ipc.instanceId)
      : discovery.instances;
    if (matching.length === 0)
      throw new PcbError(
        'CAPABILITY_UNAVAILABLE',
        'No matching KiCad IPC instance is available.',
        'Start KiCad IPC or provide an explicit ipc.instanceId.',
      );
    if (matching.length > 1 && !request.ipc.instanceId)
      throw new PcbError(
        'INVALID_REQUEST',
        'Multiple KiCad IPC instances are available; selection must be explicit.',
        'Set ipc.instanceId before previewing or applying the guarded edit.',
      );
    const selected = matching[0]!;
    if (selected.busy)
      throw new PcbError(
        'OPERATION_TIMEOUT',
        `KiCad IPC instance ${selected.id} is busy.`,
        'Retry with backoff or select a different instance.',
      );
    return selected.id;
  }

  private finish(
    request: GuardedEditRequest,
    selectedInstanceId: string,
    snapshotRef: string,
    input: {
      phase: 'applied' | 'rolled-back';
      applied: boolean;
      validationPassed: boolean;
      rolledBack: boolean;
      findings: GuardedEditResult['findings'];
    },
  ): GuardedEditResult {
    const auditWithoutHash = {
      eventId: stableId('audit', request.transactionId, request.idempotencyKey),
      actor: request.approval.actor ?? 'unknown-agent',
      correlationId: stableId('corr', request.transactionId, request.idempotencyKey),
      tokenRedacted: true as const,
      toolVersion: this.toolVersion,
    };
    const base = {
      schemaVersion: '1.0' as const,
      transactionId: request.transactionId,
      phase: input.phase,
      targetPath: request.target.path,
      selectedInstanceId,
      applied: input.applied,
      validationPassed: input.validationPassed,
      rolledBack: input.rolledBack,
      idempotencyKey: request.idempotencyKey,
      snapshotRef,
      audit: {
        ...auditWithoutHash,
        eventHash: `sha256:${hash(canonical(auditWithoutHash))}`,
      },
      findings: input.findings,
    };
    return guardedEditResultSchema.parse({
      ...base,
      resultHash: `sha256:${hash(canonical(base))}`,
    });
  }

  private async loadRequest(path: string): Promise<GuardedEditRequest> {
    try {
      return guardedEditRequestSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Guarded edit request is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

function stableId(prefix: string, ...parts: string[]): string {
  return `${prefix}:${hash(parts.join('\u0000')).slice(0, 24)}`;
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
