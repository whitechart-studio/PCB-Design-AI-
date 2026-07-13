import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { KnowledgeBundleManifest } from '@pcb/contracts';
import { WorkspaceBoundary } from '../workspace/workspace-boundary.js';
import { FileBundleStore } from './file-bundle-store.js';

const manifest: KnowledgeBundleManifest = {
  schemaVersion: '1.0',
  id: 'bundle:ti-power-demo',
  name: 'TI Power Demo Bundle',
  version: '2026.07.13',
  vendor: 'Texas Instruments',
  description: 'Minimal governed TI-style power bundle fixture.',
  domains: ['power-regulators'],
  trustState: 'reviewed',
  createdAt: '2026-07-13T00:00:00.000Z',
  sources: [],
  components: [],
  patterns: [],
  rules: [],
  changelog: [],
};

describe('FileBundleStore', () => {
  it('installs bundles deterministically and writes a reproducible lockfile', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-bundles-'));
    const store = new FileBundleStore(
      new WorkspaceBoundary(root, { writeRoots: ['.pcb/bundles'] }),
      '.pcb/bundles',
      () => new Date('2026-07-13T00:00:00.000Z'),
    );
    const first = await store.install(manifest);
    const second = await store.install(manifest);
    expect(second.manifestHash).toBe(first.manifestHash);
    expect((await store.registry()).bundles).toHaveLength(1);
    const lock = await store.lock();
    expect(lock).toMatchObject({
      schemaVersion: '1.0',
      bundles: [{ id: 'bundle:ti-power-demo', version: '2026.07.13' }],
    });
    expect(
      JSON.parse(await readFile(join(root, '.pcb/bundles/registry.json'), 'utf8')),
    ).toMatchObject({ schemaVersion: '1.0' });
    expect(JSON.parse(await readFile(join(root, '.pcb/bundles/lock.json'), 'utf8'))).toMatchObject({
      schemaVersion: '1.0',
    });
  });
});
