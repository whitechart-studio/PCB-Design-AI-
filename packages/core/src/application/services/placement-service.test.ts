import { describe, expect, it } from 'vitest';
import type { BoardReadModel, PlacementProfile } from '@pcb/contracts';
import { PlacementService } from './placement-service.js';

const point = (x: number, y: number) => ({ x, y, unit: 'mm' as const });
const source = (uuid: string) => ({ path: `/${uuid}`, uuid });
const board: BoardReadModel = {
  schemaVersion: '1.0',
  sourcePath: 'board.kicad_pcb',
  sourceHash: `sha256:${'a'.repeat(64)}`,
  kicadVersion: '9.0.7',
  thicknessMm: 1.6,
  layers: [],
  nets: [],
  footprints: [
    {
      id: 'j1',
      libraryId: 'Connector',
      reference: 'J1',
      value: 'USB',
      layer: 'F.Cu',
      position: point(2, 5),
      rotationDeg: 90,
      source: source('j1'),
      pads: [],
    },
    {
      id: 'u1',
      libraryId: 'IC',
      reference: 'U1',
      value: 'MCU',
      layer: 'F.Cu',
      position: point(10, 10),
      rotationDeg: 0,
      source: source('u1'),
      pads: [],
    },
    {
      id: 'c1',
      libraryId: 'C',
      reference: 'C1',
      value: '100n',
      layer: 'F.Cu',
      position: point(11, 10),
      rotationDeg: 0,
      source: source('c1'),
      pads: [],
    },
    {
      id: 'y1',
      libraryId: 'Osc',
      reference: 'Y1',
      value: 'XO',
      layer: 'F.Cu',
      position: point(30, 10),
      rotationDeg: 0,
      source: source('y1'),
      pads: [],
    },
  ],
  tracks: [],
  vias: [],
  zones: [],
  graphics: [],
  groups: [],
  dimensions: [],
  rules: { netClasses: [] },
  stackup: { finish: null, layers: [] },
  diagnostics: [],
};

const profile: PlacementProfile = {
  schemaVersion: '1.0',
  name: 'placement-v1',
  boardRegion: { min: { x: 0, y: 0 }, max: { x: 40, y: 20 } },
  gridMm: 1,
  limits: {
    edgeClearanceMm: 1,
    courtyardClearanceMm: 0.25,
    reworkClearanceMm: 0.25,
    maximumComponentHeightMm: 5,
    maximumGroupSpreadMm: 8,
  },
  components: [
    {
      reference: 'J1',
      widthMm: 5,
      depthMm: 6,
      heightMm: 4,
      role: 'connector',
      group: 'io',
      fixed: true,
      requiredRotationDeg: 0,
      preferredRegion: { min: { x: 0, y: 2 }, max: { x: 6, y: 12 } },
      thermalClass: 'low',
      noiseClass: 'mixed',
    },
    {
      reference: 'U1',
      widthMm: 4,
      depthMm: 4,
      heightMm: 2,
      role: 'high-speed',
      group: 'digital',
      fixed: false,
      thermalClass: 'medium',
      noiseClass: 'noisy',
    },
    {
      reference: 'C1',
      widthMm: 2,
      depthMm: 2,
      heightMm: 1,
      role: 'decoupling',
      group: 'digital',
      fixed: false,
      thermalClass: 'low',
      noiseClass: 'quiet',
    },
    {
      reference: 'Y1',
      widthMm: 5,
      depthMm: 5,
      heightMm: 7,
      role: 'analog',
      fixed: false,
      thermalClass: 'low',
      noiseClass: 'quiet',
    },
  ],
  relationships: [
    {
      id: 'local-decoupling',
      kind: 'decoupling',
      from: 'C1',
      to: 'U1',
      maximumDistanceMm: 3,
      weight: 3,
    },
    {
      id: 'clock-isolation',
      kind: 'noise-isolation',
      from: 'Y1',
      to: 'U1',
      minimumDistanceMm: 8,
      weight: 2,
    },
  ],
};

function service(value: unknown = profile) {
  return new PlacementService(
    { read: () => Promise.resolve(board) },
    { load: () => Promise.resolve(value) },
  );
}

describe('PlacementService', () => {
  it('links placement findings to components and explicit metrics', async () => {
    const report = await service().analyze('board.kicad_pcb', 'placement.yaml');
    expect(report.passed).toBe(false);
    expect(report.findings.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'PLACEMENT_COLLISION',
        'PLACEMENT_HEIGHT_LIMIT',
        'PLACEMENT_ORIENTATION',
      ]),
    );
    expect(report.components.find((item) => item.reference === 'C1')).toMatchObject({
      nearestClearanceMm: -2,
    });
  });

  it('produces deterministic read-only semantic proposals and preserves fixed components', async () => {
    const first = await service().propose('board.kicad_pcb', 'placement.yaml');
    const second = await service().propose('board.kicad_pcb', 'placement.yaml');
    expect(second).toEqual(first);
    expect(first.approvalRequired).toBe(true);
    expect(first.applyAvailable).toBe(false);
    expect(first.readyForApproval).toBe(false);
    expect(first.findings.map((item) => item.code)).toEqual(
      expect.arrayContaining(['PLACEMENT_HEIGHT_LIMIT', 'PLACEMENT_ORIENTATION']),
    );
    expect(first.moves.some((item) => item.reference === 'J1')).toBe(false);
    expect(first.semanticDiff.map((item) => item.reference)).toEqual(
      first.semanticDiff
        .map((item) => item.reference)
        .slice()
        .sort(),
    );
    expect(first.proposalHash).toMatch(/^sha256:[a-f0-9]{64}$/);
  });

  it('rejects malformed and ambiguous profiles before analysis', async () => {
    await expect(
      service({ ...profile, components: [profile.components[0], profile.components[0]] }).analyze(
        'board',
        'bad',
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(
      service({ ...profile, gridMm: 0.001 }).analyze('board', 'unsafe-grid'),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });

  it('blocks approval when a fixed component reference cannot be resolved', async () => {
    const missingFixed: PlacementProfile = {
      ...profile,
      components: [...profile.components, { ...profile.components[0]!, reference: 'MISSING' }],
    };
    const proposal = await service(missingFixed).propose('board', 'placement');
    expect(proposal.readyForApproval).toBe(false);
    expect(proposal.findings).toContainEqual(
      expect.objectContaining({
        code: 'PLACEMENT_REFERENCE_MISSING',
        references: ['MISSING'],
      }),
    );
  });
});
