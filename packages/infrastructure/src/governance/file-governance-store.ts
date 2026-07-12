import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  governanceRegistrySchema,
  type GovernanceRegistry,
  type PromotionEvent,
} from '@pcb/contracts';
import { PcbError, type GovernanceStorePort } from '@pcb/core';
import type { WorkspaceAuthorizer } from '../workspace/workspace-boundary.js';

const EMPTY_REGISTRY: GovernanceRegistry = { schemaVersion: '1.0', events: [] };

export class FileGovernanceStore implements GovernanceStorePort {
  private mutation = Promise.resolve();
  constructor(
    private readonly workspace: WorkspaceAuthorizer,
    private readonly path = '.pcb/governance/promotions.json',
  ) {}
  async registry(): Promise<GovernanceRegistry> {
    const writablePath = await this.workspace.authorizeWrite(this.path);
    if (!(await exists(writablePath))) return structuredClone(EMPTY_REGISTRY);
    const path = await this.workspace.authorizeRead(this.path);
    return verifyRegistry(governanceRegistrySchema.parse(JSON.parse(await readFile(path, 'utf8'))));
  }
  async append(event: PromotionEvent): Promise<void> {
    const operation = this.mutation.then(async () => {
      const registry = await this.registry();
      const destination = await this.workspace.authorizeWrite(this.path);
      await mkdir(dirname(destination), { recursive: true });
      const temporary = await this.workspace.authorizeWrite(`${this.path}.${randomUUID()}.tmp`);
      await writeFile(
        temporary,
        `${JSON.stringify(governanceRegistrySchema.parse({ ...registry, events: [...registry.events, event] }), null, 2)}\n`,
        { flag: 'wx' },
      );
      await rename(temporary, destination);
    });
    this.mutation = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function verifyRegistry(registry: GovernanceRegistry): GovernanceRegistry {
  const latestByAsset = new Map<string, PromotionEvent>();
  for (const event of registry.events) {
    const latest = latestByAsset.get(event.assetId);
    if ((latest?.eventHash ?? null) !== event.previousEventHash)
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        `Governance chain is broken for ${event.assetId}.`,
        'Restore the promotion registry from a trusted source or replay validated promotion events.',
      );
    const expectedHash = `sha256:${createHash('sha256')
      .update(JSON.stringify(eventBody(event)))
      .digest('hex')}` as const;
    if (event.eventHash !== expectedHash)
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        `Governance event ${event.eventId} failed hash verification.`,
        'Treat the registry as tampered until the event chain is reconciled.',
      );
    latestByAsset.set(event.assetId, event);
  }
  return registry;
}

function eventBody(event: PromotionEvent): Omit<PromotionEvent, 'eventId' | 'eventHash'> {
  return {
    schemaVersion: event.schemaVersion,
    assetId: event.assetId,
    revision: event.revision,
    fingerprint: event.fingerprint,
    from: event.from,
    to: event.to,
    reviewer: event.reviewer,
    reason: event.reason,
    evidenceIds: event.evidenceIds,
    reviewedAt: event.reviewedAt,
    previousEventHash: event.previousEventHash,
  };
}
