import { describe, expect, it } from 'vitest';
import type {
  InstalledKnowledgeBundle,
  KnowledgeBundleLockfile,
  KnowledgeBundleManifest,
  KnowledgeBundleRegistry,
} from '@pcb/contracts';
import type { BundleStorePort } from '../ports/bundle-store-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { BundleService } from './bundle-service.js';

const manifest: KnowledgeBundleManifest = {
  schemaVersion: '1.0',
  id: 'bundle:test',
  name: 'Test Bundle',
  version: '1.0.0',
  description: 'Test schematic knowledge bundle.',
  domains: ['power'],
  trustState: 'reviewed',
  sources: [],
  components: [],
  patterns: [],
  rules: [],
};

const installed: InstalledKnowledgeBundle = {
  ...manifest,
  installedAt: '2026-07-13T00:00:00.000Z',
  manifestHash: `sha256:${'a'.repeat(64)}`,
};

class FakeDocuments implements StructuredDocumentPort {
  constructor(private readonly value: unknown) {}
  load(): Promise<unknown> {
    return Promise.resolve(this.value);
  }
}

class FakeStore implements BundleStorePort {
  installed: KnowledgeBundleManifest | undefined;
  install(input: KnowledgeBundleManifest): Promise<InstalledKnowledgeBundle> {
    this.installed = input;
    return Promise.resolve(installed);
  }
  registry(): Promise<KnowledgeBundleRegistry> {
    return Promise.resolve({ schemaVersion: '1.0', bundles: [installed] });
  }
  lock(): Promise<KnowledgeBundleLockfile> {
    return Promise.resolve({
      schemaVersion: '1.0',
      lockedAt: '2026-07-13T00:00:00.000Z',
      bundles: [
        {
          id: installed.id,
          name: installed.name,
          version: installed.version,
          manifestHash: installed.manifestHash,
          trustState: installed.trustState,
          domains: installed.domains,
        },
      ],
    });
  }
}

describe('BundleService', () => {
  it('validates bundle manifests before installation', async () => {
    const store = new FakeStore();
    await expect(
      new BundleService(new FakeDocuments(manifest), store).install('bundle.yaml'),
    ).resolves.toMatchObject({ id: 'bundle:test' });
    expect(store.installed).toMatchObject({ id: 'bundle:test', trustState: 'reviewed' });
  });

  it('rejects invalid bundle manifests before storage', async () => {
    const store = new FakeStore();
    await expect(
      new BundleService(new FakeDocuments({ ...manifest, domains: [] }), store).install(
        'bundle.yaml',
      ),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(store.installed).toBeUndefined();
  });

  it('inspects installed bundles and reports unknown IDs', async () => {
    const service = new BundleService(new FakeDocuments(manifest), new FakeStore());
    await expect(service.inspect('bundle:test')).resolves.toMatchObject({ id: 'bundle:test' });
    await expect(service.inspect('bundle:missing')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
  });

  it('returns reproducible lockfile fields from installed bundles', async () => {
    const lockfile = await new BundleService(new FakeDocuments(manifest), new FakeStore()).lock();
    expect(lockfile.bundles).toEqual([
      {
        id: 'bundle:test',
        name: 'Test Bundle',
        version: '1.0.0',
        manifestHash: installed.manifestHash,
        trustState: 'reviewed',
        domains: ['power'],
      },
    ]);
  });
});
