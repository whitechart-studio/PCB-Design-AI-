import { createHash } from 'node:crypto';
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EditTransactionPlan } from '@pcb/contracts';
import { WorkspaceBoundary } from '../workspace/workspace-boundary.js';
import {
  FileEditTransactionAdapter,
  type AtomicFileOperations,
} from './file-edit-transaction-adapter.js';

const digest = (value: string) => `sha256:${createHash('sha256').update(value).digest('hex')}`;

async function fixture(proposed = '{"revision":2}\n', files?: AtomicFileOperations) {
  const root = await mkdtemp(join(tmpdir(), 'pcb-edit-'));
  await mkdir(join(root, 'designs'));
  await mkdir(join(root, 'proposals'));
  const before = '{"revision":1}\n';
  await writeFile(join(root, 'designs/board.json'), before);
  await writeFile(join(root, 'proposals/board.json'), proposed);
  const adapter = new FileEditTransactionAdapter(
    new WorkspaceBoundary(root, { writeRoots: ['designs', '.pcb/transactions'] }),
    '.pcb/transactions',
    files,
  );
  const plan: EditTransactionPlan = {
    schemaVersion: '1.0',
    transactionId: 'edit:test',
    idempotencyKey: 'edit:test:1',
    actor: 'agent',
    sourceRevision: 'abc123',
    toolVersion: '0.1.0',
    operation: 'replace-file',
    targetPath: 'designs/board.json',
    sourcePath: 'proposals/board.json',
    beforeHash: digest(before),
    proposedHash: digest(proposed),
    beforeBytes: Buffer.byteLength(before),
    proposedBytes: Buffer.byteLength(proposed),
    validation: 'json-document',
    approvalRequired: true,
    planHash: `sha256:${'c'.repeat(64)}`,
  };
  return { root, before, proposed, adapter, plan };
}

describe('FileEditTransactionAdapter', () => {
  it('commits atomically and treats an exact retry as an idempotent replay', async () => {
    const { root, proposed, adapter, plan } = await fixture();
    expect(await adapter.apply(plan)).toMatchObject({
      status: 'committed',
      idempotentReplay: false,
    });
    expect(await readFile(join(root, plan.targetPath), 'utf8')).toBe(proposed);
    expect(await adapter.apply(plan)).toMatchObject({
      status: 'committed',
      idempotentReplay: true,
    });
  });

  it('restores the exact prior bytes when post-write validation fails', async () => {
    const { root, before, adapter, plan } = await fixture('{invalid json');
    const result = await adapter.apply(plan);
    expect(result).toMatchObject({ status: 'rolled-back', validation: { passed: false } });
    expect(await readFile(join(root, plan.targetPath), 'utf8')).toBe(before);
  });

  it('rejects reuse of a transaction identity with a different plan', async () => {
    const { adapter, plan } = await fixture();
    await adapter.apply(plan);
    await expect(
      adapter.apply({ ...plan, planHash: `sha256:${'d'.repeat(64)}` }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });

  it('reports absent, committed, and rolled-back recovery states deterministically', async () => {
    const committed = await fixture();
    await expect(committed.adapter.inspect('designs')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(
      committed.adapter.getCommitted(committed.plan.transactionId),
    ).resolves.toBeUndefined();
    await expect(committed.adapter.recover('edit:absent')).resolves.toMatchObject({
      action: 'none',
      journalState: 'absent',
    });
    await committed.adapter.apply(committed.plan);
    await expect(committed.adapter.recover(committed.plan.transactionId)).resolves.toMatchObject({
      action: 'committed',
      journalState: 'committed',
    });
    await expect(
      committed.adapter.getCommitted(committed.plan.transactionId),
    ).resolves.toMatchObject({
      result: { status: 'committed', idempotentReplay: true },
    });

    const rolledBack = await fixture('{invalid json');
    await rolledBack.adapter.apply(rolledBack.plan);
    await expect(rolledBack.adapter.recover(rolledBack.plan.transactionId)).resolves.toMatchObject({
      action: 'none',
      journalState: 'rolled-back',
    });
  });

  it('restores a hash-verified snapshot after an interrupted apply', async () => {
    const { root, before, adapter, plan } = await fixture();
    await adapter.apply(plan);
    const key = createHash('sha256').update(plan.transactionId).digest('hex').slice(0, 32);
    const journalPath = join(root, '.pcb/transactions', key, 'journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as Record<string, unknown>;
    await writeFile(journalPath, `${JSON.stringify({ ...journal, state: 'applied' }, null, 2)}\n`);
    await expect(adapter.recover(plan.transactionId)).resolves.toMatchObject({
      action: 'restored',
      journalState: 'applied',
    });
    expect(await readFile(join(root, plan.targetPath), 'utf8')).toBe(before);
  });

  it('refuses concurrent mutation while another live process owns the target lock', async () => {
    const { root, adapter, plan } = await fixture();
    const target = await realpath(join(root, plan.targetPath));
    const key = createHash('sha256').update(target).digest('hex');
    const lock = join(root, '.pcb/transactions/locks', `${key}.lock`);
    await mkdir(join(root, '.pcb/transactions/locks'), { recursive: true });
    await writeFile(lock, `${JSON.stringify({ pid: process.pid })}\n`);
    await expect(adapter.apply(plan)).rejects.toMatchObject({ code: 'OPERATION_TIMEOUT' });
  });

  it('preserves the target and removes partial output when storage reports disk full', async () => {
    const files: AtomicFileOperations = {
      write: async (path, data) => {
        if (path.includes('.edit-')) {
          await writeFile(path, Buffer.from(data).subarray(0, 4), { flag: 'wx' });
          throw Object.assign(new Error('simulated disk full'), { code: 'ENOSPC' });
        }
        await writeFile(path, data, { flag: 'wx' });
      },
      move: rename,
      remove: async (path) => rm(path, { force: true }),
    };
    const { root, before, adapter, plan } = await fixture('{"revision":2}\n', files);
    await expect(adapter.apply(plan)).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(await readFile(join(root, plan.targetPath), 'utf8')).toBe(before);
    expect((await readdir(join(root, 'designs'))).some((name) => name.includes('.edit-'))).toBe(
      false,
    );
  });
});
