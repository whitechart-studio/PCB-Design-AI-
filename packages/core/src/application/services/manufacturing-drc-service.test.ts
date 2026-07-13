import { describe, expect, it } from 'vitest';
import type { BoardReadModel, ManufacturingDrcProfile } from '@pcb/contracts';
import { ManufacturingDrcService } from './manufacturing-drc-service.js';

const source = { path: 'board.kicad_pcb', uuid: 'source' };
const point = (x: number, y: number) => ({ x, y, unit: 'mm' as const });
const board: BoardReadModel = {
  schemaVersion: '1.0',
  sourcePath: 'board.kicad_pcb',
  sourceHash: `sha256:${'a'.repeat(64)}`,
  kicadVersion: '20250101',
  thicknessMm: 1.6,
  layers: [
    { id: 0, name: 'F.Cu', type: 'signal', copper: true },
    { id: 2, name: 'B.Cu', type: 'signal', copper: true },
  ],
  nets: [
    { id: 0, name: '' },
    { id: 1, name: 'GND' },
    { id: 2, name: 'CLK' },
  ],
  footprints: [
    {
      id: 'h1',
      libraryId: 'MountingHole',
      reference: 'H1',
      value: 'MountingHole',
      layer: 'F.Cu',
      position: point(5, 8),
      source,
      pads: [
        {
          id: 'h1-pad',
          number: '',
          type: 'np_thru_hole',
          shape: 'circle',
          position: point(5, 8),
          size: { x: 0.8, y: 0.8, unit: 'mm' },
          drillMm: 0.8,
          source,
        },
      ],
    },
    {
      id: 'tp',
      libraryId: 'TestPoint',
      reference: 'TP1',
      value: 'GND',
      layer: 'F.Cu',
      position: point(5, 5),
      source,
      pads: [
        {
          id: 'tp-pad',
          number: '1',
          type: 'thru_hole',
          shape: 'circle',
          position: point(5, 5),
          size: { x: 0.8, y: 0.8, unit: 'mm' },
          drillMm: 0.3,
          netId: 1,
          source,
        },
      ],
    },
    {
      id: 'u1',
      libraryId: 'QFN',
      reference: 'U1',
      value: 'MCU',
      layer: 'F.Cu',
      position: point(9.9, 5),
      source,
      pads: [
        {
          id: 'u1-pad',
          number: '1',
          type: 'thru_hole',
          shape: 'circle',
          position: point(9.9, 5),
          size: { x: 0.3, y: 0.3, unit: 'mm' },
          drillMm: 0.25,
          netId: 2,
          source,
        },
      ],
    },
  ],
  tracks: [
    {
      id: 'thin',
      start: point(0.1, 5),
      end: point(9, 5),
      widthMm: 0.1,
      layer: 'F.Cu',
      netId: 2,
      source,
    },
    {
      id: 'bottom',
      start: point(2, 2),
      end: point(2.2, 2),
      widthMm: 0.2,
      layer: 'B.Cu',
      netId: 1,
      source,
    },
  ],
  vias: [
    {
      id: 'small-ring',
      position: point(5, 5),
      sizeMm: 0.4,
      drillMm: 0.3,
      layers: ['F.Cu', 'B.Cu'],
      netId: 1,
      source,
    },
  ],
  zones: [],
  groups: [],
  dimensions: [],
  graphics: [
    {
      id: 'outline',
      kind: 'rect',
      layer: 'Edge.Cuts',
      points: [point(0, 0), point(10, 10)],
      source,
    },
  ],
  rules: { netClasses: [] },
  stackup: { finish: 'ENIG', layers: [] },
  diagnostics: [],
};
const profile: ManufacturingDrcProfile = {
  schemaVersion: '1.0',
  name: 'Fab',
  failOn: 'error',
  requireTestAccess: true,
  limits: {
    minimumTrackWidthMm: 0.15,
    minimumDrillMm: 0.2,
    maximumDrillMm: 1,
    minimumAnnularRingMm: 0.1,
    minimumEdgeClearanceMm: 0.2,
    minimumMaskSliverMm: 0.1,
    minimumPasteApertureMm: 0.1,
    minimumSilkscreenClearanceMm: 0.1,
    minimumCourtyardClearanceMm: 0.2,
    minimumTestPointDiameterMm: 1,
    maximumCopperImbalancePercent: 25,
  },
  waivers: [
    {
      id: 'mask',
      code: 'DRC_MASK_EVIDENCE_UNAVAILABLE',
      scope: 'board',
      justification: 'Native KiCad report retained as evidence.',
      approvedBy: 'fab',
    },
  ],
};

function service(value: unknown = profile, model: BoardReadModel = board) {
  return new ManufacturingDrcService(
    { read: () => Promise.resolve(model) },
    { load: () => Promise.resolve(value) },
  );
}

describe('ManufacturingDrcService', () => {
  it('reports categorized profile violations and traceable waivers deterministically', async () => {
    const first = await service().run('board', 'profile');
    const second = await service().run('board', 'profile');
    expect(first).toEqual(second);
    expect(first.passed).toBe(false);
    expect(first.findings.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'DRC_TRACK_WIDTH',
        'DRC_ANNULAR_RING',
        'DRC_EDGE_CLEARANCE',
        'DRC_TEST_ACCESS',
        'DRC_TEST_POINT_SIZE',
        'DRC_COPPER_IMBALANCE',
      ]),
    );
    expect(
      first.findings.find((item) => item.code === 'DRC_MASK_EVIDENCE_UNAVAILABLE')?.waiver,
    ).toMatchObject({ id: 'mask', approvedBy: 'fab' });
    expect(first.counts.waived).toBe(1);
    expect(first.findings.some((item) => item.scope === 'pad:H1.')).toBe(false);
    expect(new Set(first.findings.map((item) => item.category))).toEqual(
      new Set(['assembly', 'fabrication', 'mechanical']),
    );
  });

  it('honors release policy and expired waivers', async () => {
    const permissive = structuredClone(profile);
    permissive.failOn = 'never';
    permissive.waivers[0]!.expiresOn = '2020-01-01';
    const report = await service(permissive).run('board', 'profile');
    expect(report.passed).toBe(true);
    expect(
      report.findings.find((item) => item.code === 'DRC_MASK_EVIDENCE_UNAVAILABLE')?.waiver,
    ).toBeUndefined();
  });

  it('rejects malformed profiles and missing outlines', async () => {
    await expect(service({ schemaVersion: '1.0' }).run('board', 'profile')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    const noOutline = structuredClone(board);
    noOutline.graphics = [];
    const report = await service(profile, noOutline).run('board', 'profile');
    expect(report.findings).toContainEqual(
      expect.objectContaining({ code: 'DRC_OUTLINE_UNAVAILABLE' }),
    );
  });
});
