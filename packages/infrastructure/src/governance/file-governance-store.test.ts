import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorkspaceBoundary } from '../workspace/workspace-boundary.js';
import { FileGovernanceStore } from './file-governance-store.js';

const fingerprint = `sha256:${'a'.repeat(64)}` as const;

describe('FileGovernanceStore', () => {
  it('persists promotion events and rejects tampered history', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-governance-'));
    const store = new FileGovernanceStore(
      new WorkspaceBoundary(root, { writeRoots: ['.pcb/governance'] }),
    );
    await store.append({
      schemaVersion: '1.0',
      assetId: 'asset:symbol',
      revision: '1',
      fingerprint,
      from: 'vendor',
      to: 'staging',
      reviewer: 'reviewer',
      reason: 'Validated against controlled fixture',
      evidenceIds: ['evidence:1'],
      reviewedAt: '2026-01-01T00:00:00.000Z',
      previousEventHash: null,
      eventId: `promotion:${'b'.repeat(24)}`,
      eventHash: 'sha256:204d41854f11d30975e79d2b080cfc769716a7106416221c88d29caf19b2a4c4',
    });
    expect((await store.registry()).events).toHaveLength(1);

    const path = join(root, '.pcb/governance/promotions.json');
    const registry = JSON.parse(await readFile(path, 'utf8')) as { events: Array<{ to: string }> };
    registry.events[0]!.to = 'production-approved';
    await writeFile(path, `${JSON.stringify(registry, null, 2)}\n`);

    await expect(store.registry()).rejects.toMatchObject({
      code: 'ENGINEERING_VALIDATION_FAILED',
    });
  });
});
