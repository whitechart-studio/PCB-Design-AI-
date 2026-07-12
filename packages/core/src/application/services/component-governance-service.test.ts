import { describe, expect, it } from 'vitest';
import type { GovernanceRegistry, PromotionEvent } from '@pcb/contracts';
import type { GovernanceStorePort } from '../ports/governance-store-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { ComponentGovernanceService } from './component-governance-service.js';
class Documents implements StructuredDocumentPort {
  constructor(private value: unknown) {}
  load() {
    return Promise.resolve(this.value);
  }
}
class Store implements GovernanceStorePort {
  value: GovernanceRegistry = { schemaVersion: '1.0', events: [] };
  registry() {
    return Promise.resolve(this.value);
  }
  append(event: PromotionEvent) {
    this.value = { ...this.value, events: [...this.value.events, event] };
    return Promise.resolve();
  }
}
const hash = (letter: string) => `sha256:${letter.repeat(64)}`;
const component = {
  id: 'component:test',
  internalPartNumber: 'PART-1',
  manufacturer: { name: 'Maker', partNumber: 'MPN' },
  datasheetSourceId: 'source:data',
  lifecycle: 'active',
  ratings: {},
  derating: [],
  sourcing: [],
  assets: {
    symbol: {
      assetId: 'asset:symbol',
      revision: '1',
      fingerprint: hash('a'),
      validationManifestId: 'manifest:1',
    },
    footprint: {
      assetId: 'asset:footprint',
      revision: '1',
      fingerprint: hash('b'),
      validationManifestId: 'manifest:1',
    },
    model: {
      assetId: 'asset:model',
      revision: '1',
      fingerprint: hash('c'),
      validationManifestId: 'manifest:1',
    },
  },
  alternates: [],
};
describe('ComponentGovernanceService', () => {
  it('records an immutable promotion chain', async () => {
    const store = new Store();
    const service = new ComponentGovernanceService(new Documents(component), store);
    const base = {
      assetId: 'asset:symbol',
      revision: '1',
      fingerprint: hash('a'),
      reviewer: 'reviewer',
      reason: 'Validated against controlled fixture',
      evidenceIds: ['evidence:1'],
      reviewedAt: '2026-01-01T00:00:00.000Z',
    };
    const first = await service.promote({ ...base, from: 'vendor', to: 'staging' });
    const second = await service.promote({ ...base, from: 'staging', to: 'reviewed' });
    expect(second.previousEventHash).toBe(first.eventHash);
  });
  it('rejects invalid transition skipping review', async () => {
    const service = new ComponentGovernanceService(new Documents(component), new Store());
    await expect(
      service.promote({
        assetId: 'asset:symbol',
        revision: '1',
        fingerprint: hash('a'),
        from: 'vendor',
        to: 'production-approved',
        reviewer: 'r',
        reason: 'Not enough review evidence',
        evidenceIds: ['e:1'],
        reviewedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });
  it('blocks production when exact asset revisions are not approved', async () => {
    const service = new ComponentGovernanceService(new Documents(component), new Store());
    expect((await service.eligibility('part')).blockers).toHaveLength(3);
  });
  it('allows production only after all exact asset fingerprints are approved', async () => {
    const service = new ComponentGovernanceService(new Documents(component), new Store());
    for (const asset of Object.values(component.assets)) {
      const base = {
        assetId: asset.assetId,
        revision: asset.revision,
        fingerprint: asset.fingerprint,
        reviewer: 'reviewer',
        reason: 'Validated against controlled fixture',
        evidenceIds: ['evidence:1'],
        reviewedAt: '2026-01-01T00:00:00.000Z',
      };
      await service.promote({ ...base, from: 'vendor', to: 'staging' });
      await service.promote({ ...base, from: 'staging', to: 'reviewed' });
      await service.promote({ ...base, from: 'reviewed', to: 'production-approved' });
    }
    expect(await service.eligibility('part')).toMatchObject({ eligible: true, blockers: [] });
  });
  it('restarts approval from vendor when an asset fingerprint changes', async () => {
    const store = new Store();
    const service = new ComponentGovernanceService(new Documents(component), store);
    const base = {
      assetId: 'asset:symbol',
      revision: '1',
      fingerprint: hash('a'),
      reviewer: 'reviewer',
      reason: 'Validated against controlled fixture',
      evidenceIds: ['evidence:1'],
      reviewedAt: '2026-01-01T00:00:00.000Z',
    };
    await service.promote({ ...base, from: 'vendor', to: 'staging' });
    await service.promote({ ...base, from: 'staging', to: 'reviewed' });
    await service.promote({ ...base, from: 'reviewed', to: 'production-approved' });
    await expect(
      service.promote({ ...base, fingerprint: hash('d'), from: 'staging', to: 'reviewed' }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    const restarted = await service.promote({
      ...base,
      fingerprint: hash('d'),
      from: 'vendor',
      to: 'staging',
    });
    expect(restarted.previousEventHash).toBe(store.value.events.at(-2)?.eventHash);
    expect((await service.eligibility('part')).blockers).toContainEqual(
      expect.objectContaining({ assetId: 'asset:symbol' }),
    );
  });
});
