import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
  editTransactionJournalSchema,
  type EditTransactionJournal,
  type EditTransactionPlan,
} from '@pcb/contracts';
import { PcbError, type EditTransactionPort } from '@pcb/core';
import type { WorkspaceAuthorizer } from '../workspace/workspace-boundary.js';

export interface AtomicFileOperations {
  write(path: string, data: string | Buffer): Promise<void>;
  move(source: string, destination: string): Promise<void>;
  remove(path: string): Promise<void>;
}

const atomicFileOperations: AtomicFileOperations = {
  write: async (path, data) => writeFile(path, data, { flag: 'wx' }),
  move: rename,
  remove: async (path) => rm(path, { force: true }),
};

export class FileEditTransactionAdapter implements EditTransactionPort {
  public constructor(
    private readonly workspace: WorkspaceAuthorizer,
    private readonly journalRoot = '.pcb/transactions',
    private readonly files: AtomicFileOperations = atomicFileOperations,
  ) {}

  public async inspect(path: string) {
    const approved = await this.workspace.authorizeRead(path);
    const metadata = await stat(approved);
    if (!metadata.isFile()) throw new PcbError('INVALID_REQUEST', `${path} is not a regular file.`);
    const data = await readFile(approved);
    return { sha256: digest(data), bytes: data.byteLength };
  }

  public async getCommitted(transactionId: string) {
    const paths = await this.paths(transactionId);
    const journal = await readJournal(paths.journal);
    if (!journal || journal.state !== 'committed') return undefined;
    assertJournalIdentity(journal, transactionId);
    return {
      plan: journal.plan,
      result: {
        status: 'committed' as const,
        beforeHash: journal.plan.beforeHash,
        afterHash: journal.afterHash,
        validation: journal.validation,
        idempotentReplay: true,
        recoveryJournal: paths.relativeJournal,
      },
    };
  }

  public async apply(plan: EditTransactionPlan) {
    const target = await this.workspace.authorizeWrite(plan.targetPath);
    const lock = await this.acquireLock(target);
    try {
      return await this.applyLocked(plan);
    } finally {
      await rm(lock, { force: true });
    }
  }

  private async applyLocked(plan: EditTransactionPlan) {
    const targetRead = await this.workspace.authorizeRead(plan.targetPath);
    const sourceRead = await this.workspace.authorizeRead(plan.sourcePath);
    const targetWrite = await this.workspace.authorizeWrite(plan.targetPath);
    const paths = await this.paths(plan.transactionId);
    const prior = await readJournal(paths.journal);
    if (prior && prior.plan.planHash !== plan.planHash)
      throw new PcbError(
        'INVALID_REQUEST',
        'Transaction identifier was already used for a different plan.',
      );
    if (prior?.state === 'committed')
      return {
        status: 'committed' as const,
        beforeHash: prior.plan.beforeHash,
        afterHash: prior.afterHash,
        validation: prior.validation,
        idempotentReplay: true,
        recoveryJournal: paths.relativeJournal,
      };
    if (prior?.state === 'prepared' || prior?.state === 'applied')
      await this.recover(plan.transactionId);

    const [before, proposed] = await Promise.all([readFile(targetRead), readFile(sourceRead)]);
    if (digest(before) !== plan.beforeHash || digest(proposed) !== plan.proposedHash)
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        'Transaction inputs changed after preview and before apply.',
      );
    await mkdir(paths.directory, { recursive: true });
    await writeFile(paths.backup, before);
    let journal: EditTransactionJournal = {
      schemaVersion: '1.0',
      transactionId: plan.transactionId,
      state: 'prepared',
      plan,
      afterHash: plan.beforeHash,
      validation: { passed: false, validator: plan.validation, message: 'Pending apply.' },
    };
    await writeJournal(paths.journal, journal, this.files);
    await replaceFile(targetWrite, proposed, this.files);
    journal = { ...journal, state: 'applied', afterHash: plan.proposedHash };
    await writeJournal(paths.journal, journal, this.files);

    const validation = validate(proposed, plan.validation);
    if (!validation.passed) {
      await replaceFile(targetWrite, before, this.files);
      journal = {
        ...journal,
        state: 'rolled-back',
        afterHash: plan.beforeHash,
        validation,
      };
      await writeJournal(paths.journal, journal, this.files);
      return {
        status: 'rolled-back' as const,
        beforeHash: plan.beforeHash,
        afterHash: plan.beforeHash,
        validation,
        idempotentReplay: false,
        recoveryJournal: paths.relativeJournal,
      };
    }
    journal = { ...journal, state: 'committed', validation };
    await writeJournal(paths.journal, journal, this.files);
    return {
      status: 'committed' as const,
      beforeHash: plan.beforeHash,
      afterHash: plan.proposedHash,
      validation,
      idempotentReplay: false,
      recoveryJournal: paths.relativeJournal,
    };
  }

  public async recover(transactionId: string) {
    const paths = await this.paths(transactionId);
    const journal = await readJournal(paths.journal);
    if (!journal)
      return {
        schemaVersion: '1.0' as const,
        transactionId,
        action: 'none' as const,
        journalState: 'absent' as const,
      };
    assertJournalIdentity(journal, transactionId);
    const target = await this.workspace.authorizeWrite(journal.plan.targetPath);
    const lock = await this.lockPath(target);
    await clearStaleLock(lock);
    if (journal.state === 'committed') {
      return {
        schemaVersion: '1.0' as const,
        transactionId,
        action: 'committed' as const,
        journalState: journal.state,
      };
    }
    if (journal.state === 'rolled-back') {
      return {
        schemaVersion: '1.0' as const,
        transactionId,
        action: 'none' as const,
        journalState: journal.state,
      };
    }
    const backup = await readFile(paths.backup);
    if (digest(backup) !== journal.plan.beforeHash)
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        'Recovery snapshot does not match the journaled pre-edit hash.',
      );
    await replaceFile(target, backup, this.files);
    await writeJournal(
      paths.journal,
      {
        ...journal,
        state: 'rolled-back',
        afterHash: journal.plan.beforeHash,
        validation: {
          passed: false,
          validator: 'crash-recovery',
          message: 'Restored the pre-transaction snapshot after interrupted apply.',
        },
      },
      this.files,
    );
    return {
      schemaVersion: '1.0' as const,
      transactionId,
      action: 'restored' as const,
      journalState: journal.state,
    };
  }

  private async paths(transactionId: string) {
    const key = createHash('sha256').update(transactionId).digest('hex').slice(0, 32);
    const relativeDirectory = `${this.journalRoot}/${key}`;
    const directory = await this.workspace.authorizeWrite(relativeDirectory);
    return {
      directory,
      journal: join(directory, 'journal.json'),
      backup: join(directory, 'before.snapshot'),
      relativeJournal: `${relativeDirectory}/journal.json`,
    };
  }

  private async acquireLock(target: string): Promise<string> {
    const lock = await this.lockPath(target);
    await mkdir(dirname(lock), { recursive: true });
    try {
      await writeFile(lock, `${JSON.stringify({ pid: process.pid })}\n`, {
        flag: 'wx',
      });
      return lock;
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')
        throw new PcbError(
          'OPERATION_TIMEOUT',
          'Another guarded transaction currently owns the target-file lock.',
          'Recover the interrupted transaction or retry after the active edit completes.',
        );
      throw error;
    }
  }

  private async lockPath(target: string): Promise<string> {
    const key = createHash('sha256').update(target).digest('hex');
    return await this.workspace.authorizeWrite(`${this.journalRoot}/locks/${key}.lock`);
  }
}

function validate(data: Buffer, validator: EditTransactionPlan['validation']) {
  if (validator === 'json-document') {
    try {
      JSON.parse(data.toString('utf8'));
    } catch {
      return { passed: false, validator, message: 'Proposed content is not valid JSON.' };
    }
  }
  return { passed: true, validator, message: 'Applied content matches the approved source hash.' };
}

async function replaceFile(
  target: string,
  data: Buffer,
  files: AtomicFileOperations,
): Promise<void> {
  const temporary = join(dirname(target), `.${basename(target)}.edit-${randomUUID()}`);
  try {
    await files.write(temporary, data);
    await files.move(temporary, target);
  } finally {
    await files.remove(temporary);
  }
}

async function writeJournal(
  path: string,
  journal: EditTransactionJournal,
  files: AtomicFileOperations,
): Promise<void> {
  const temporary = `${path}.tmp-${randomUUID()}`;
  try {
    await files.write(temporary, `${JSON.stringify(journal, null, 2)}\n`);
    await files.move(temporary, path);
  } finally {
    await files.remove(temporary);
  }
}

async function readJournal(path: string): Promise<EditTransactionJournal | undefined> {
  try {
    const parsed = editTransactionJournalSchema.safeParse(JSON.parse(await readFile(path, 'utf8')));
    if (!parsed.success)
      throw new PcbError('ENGINEERING_VALIDATION_FAILED', 'Recovery journal is invalid.');
    return parsed.data;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
      return undefined;
    throw error;
  }
}

function digest(data: Buffer): string {
  return `sha256:${createHash('sha256').update(data).digest('hex')}`;
}

function assertJournalIdentity(journal: EditTransactionJournal, transactionId: string): void {
  if (journal.transactionId !== transactionId || journal.plan.transactionId !== transactionId)
    throw new PcbError('ENGINEERING_VALIDATION_FAILED', 'Recovery journal identity mismatch.');
}

async function clearStaleLock(lock: string): Promise<void> {
  let owner: unknown;
  try {
    owner = JSON.parse(await readFile(lock, 'utf8'));
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return;
    }
    throw error;
  }
  const pid =
    owner && typeof owner === 'object' && 'pid' in owner && typeof owner.pid === 'number'
      ? owner.pid
      : undefined;
  if (pid && processIsAlive(pid))
    throw new PcbError(
      'OPERATION_TIMEOUT',
      'The transaction target is locked by an active guarded-edit process.',
    );
  await rm(lock, { force: true });
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'EPERM');
  }
}
