import { describe, expect, it, vi } from 'vitest';
import type { EditTransactionPort } from '../ports/edit-transaction-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { EditTransactionService } from './edit-transaction-service.js';

const beforeHash = `sha256:${'a'.repeat(64)}`;
const proposedHash = `sha256:${'b'.repeat(64)}`;

function fixture() {
  const inspect = vi
    .fn()
    .mockResolvedValueOnce({ sha256: beforeHash, bytes: 10 })
    .mockResolvedValueOnce({ sha256: proposedHash, bytes: 20 });
  const apply = vi.fn().mockResolvedValue({
    status: 'committed',
    beforeHash,
    afterHash: proposedHash,
    validation: { passed: true, validator: 'json-document', message: 'Valid.' },
    idempotentReplay: false,
    recoveryJournal: '.pcb/transactions/test/journal.json',
  });
  const getCommitted = vi.fn().mockResolvedValue(undefined);
  const document: StructuredDocumentPort = {
    load: vi.fn().mockResolvedValue({
      schemaVersion: '1.0',
      transactionId: 'edit:test',
      idempotencyKey: 'edit:test:1',
      actor: 'pcb-agent',
      sourceRevision: 'abc123',
      toolVersion: '0.1.0',
      operation: {
        kind: 'replace-file',
        targetPath: 'designs/board.json',
        sourcePath: 'proposals/board.json',
        expectedTargetHash: beforeHash,
        validation: 'json-document',
      },
    }),
  };
  const port: EditTransactionPort = {
    inspect,
    getCommitted,
    apply,
    recover: vi.fn().mockResolvedValue({
      schemaVersion: '1.0',
      transactionId: 'edit:test',
      action: 'none',
      journalState: 'absent',
    }),
  };
  return { service: new EditTransactionService(document, port), apply, inspect, getCommitted };
}

describe('EditTransactionService', () => {
  it('creates a deterministic approval plan without applying the edit', async () => {
    const { service, apply } = fixture();
    const plan = await service.preview('transaction.yaml');
    expect(plan).toMatchObject({ beforeHash, proposedHash, approvalRequired: true });
    expect(plan.planHash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(apply).not.toHaveBeenCalled();
  });

  it('rejects approval for anything except the current exact plan', async () => {
    const { service, apply } = fixture();
    await expect(
      service.apply('transaction.yaml', { planHash: beforeHash, approvedBy: 'reviewer' }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(apply).not.toHaveBeenCalled();
  });

  it('applies an approved plan and returns tamper-evident audit metadata', async () => {
    const { service, inspect } = fixture();
    const plan = await service.preview('transaction.yaml');
    inspect
      .mockResolvedValueOnce({ sha256: beforeHash, bytes: 10 })
      .mockResolvedValueOnce({ sha256: proposedHash, bytes: 20 });
    const result = await service.apply('transaction.yaml', {
      planHash: plan.planHash,
      approvedBy: 'reviewer',
    });
    expect(result.status).toBe('committed');
    expect(result.audit).toMatchObject({ actor: 'pcb-agent', approvedBy: 'reviewer' });
    expect(result.audit.eventHash).toMatch(/^sha256:[a-f0-9]{64}$/);
  });

  it('returns a committed retry only when the persisted plan and artifacts still match', async () => {
    const { service, inspect, getCommitted } = fixture();
    const plan = await service.preview('transaction.yaml');
    getCommitted.mockResolvedValue({
      plan,
      result: {
        status: 'committed',
        beforeHash,
        afterHash: proposedHash,
        validation: { passed: true, validator: 'json-document', message: 'Valid.' },
        idempotentReplay: true,
        recoveryJournal: '.pcb/transactions/test/journal.json',
      },
    });
    inspect
      .mockResolvedValueOnce({ sha256: proposedHash, bytes: 20 })
      .mockResolvedValueOnce({ sha256: proposedHash, bytes: 20 });
    await expect(
      service.apply('transaction.yaml', { planHash: plan.planHash, approvedBy: 'reviewer' }),
    ).resolves.toMatchObject({ status: 'committed', idempotentReplay: true });
  });
});
