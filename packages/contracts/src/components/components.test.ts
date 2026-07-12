import { describe, expect, it } from 'vitest';
import { approvedPartSchema } from './components.js';

const approvedPart = {
  id: 'component:regulator',
  internalPartNumber: 'WC-REG-001',
  manufacturer: { name: 'Example Semi', partNumber: 'REG-001' },
  datasheetSourceId: 'source:datasheet',
  lifecycle: 'active',
  ratings: {},
  derating: [],
  sourcing: [],
  assets: {
    symbol: {
      assetId: 'asset:symbol',
      revision: '1',
      fingerprint: `sha256:${'a'.repeat(64)}`,
      validationManifestId: 'manifest:symbol',
    },
    footprint: {
      assetId: 'asset:footprint',
      revision: '1',
      fingerprint: `sha256:${'b'.repeat(64)}`,
      validationManifestId: 'manifest:footprint',
    },
    model: {
      assetId: 'asset:model',
      revision: '1',
      fingerprint: `sha256:${'c'.repeat(64)}`,
      validationManifestId: 'manifest:model',
    },
  },
};

describe('component contracts', () => {
  it('requires constraints for limited alternates', () => {
    expect(() =>
      approvedPartSchema.parse({
        ...approvedPart,
        alternates: [
          {
            componentId: 'component:alternate',
            compatibility: { pinout: true, footprint: false, electrical: true, firmware: true },
          },
        ],
      }),
    ).toThrow(/constraints/);
  });
});
