import { describe, expect, it, vi } from 'vitest';
import type { BoardReadModel, MechanicalReviewProfile } from '@pcb/contracts';
import { MechanicalReviewService } from './mechanical-review-service.js';

const point = (x: number, y: number) => ({ x, y, unit: 'mm' as const });
const source = (uuid: string) => ({ path: `/${uuid}`, uuid });
const board: BoardReadModel = {
  schemaVersion: '1.0',
  sourcePath: 'board.kicad_pcb',
  sourceHash: `sha256:${'a'.repeat(64)}`,
  kicadVersion: '9.0.7',
  thicknessMm: 1.6,
  layers: [{ id: 0, name: 'F.Cu', type: 'signal', copper: true }],
  nets: [{ id: 0, name: '' }],
  footprints: [
    {
      id: 'j1',
      libraryId: 'Connector',
      reference: 'J1',
      value: 'USB',
      layer: 'F.Cu',
      position: point(5, 5),
      rotationDeg: 90,
      models: [
        {
          path: 'usb.step',
          offsetMm: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
          rotationDeg: { x: 0, y: 0, z: 0 },
        },
      ],
      source: source('j1'),
      pads: [],
    },
    {
      id: 'u1',
      libraryId: 'IC',
      reference: 'U1',
      value: 'MCU',
      layer: 'F.Cu',
      position: point(6, 5),
      rotationDeg: 0,
      models: [],
      source: source('u1'),
      pads: [],
    },
    {
      id: 'h1',
      libraryId: 'Hole',
      reference: 'H1',
      value: 'Hole',
      layer: 'F.Cu',
      position: point(2, 2),
      models: [],
      source: source('h1'),
      pads: [
        {
          id: 'hole',
          number: '',
          type: 'np_thru_hole',
          shape: 'circle',
          position: point(2, 2),
          drillMm: 3.2,
          source: source('hole'),
        },
      ],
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
const profile: MechanicalReviewProfile = {
  schemaVersion: '1.0',
  name: 'enclosure-v1',
  requireModels: true,
  enclosure: {
    interior: { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 20, z: 8 } },
    wallClearanceMm: 0.5,
    keepoutVolumes: [{ id: 'boss', min: { x: 4, y: 4, z: 1 }, max: { x: 5, y: 5, z: 7 } }],
    cableAccessVolumes: [],
    mountingHoles: [{ id: 'mount-a', xMm: 3, yMm: 2, diameterMm: 3.2, toleranceMm: 0.2 }],
  },
  componentBodies: [
    {
      reference: 'J1',
      widthMm: 4,
      depthMm: 6,
      heightMm: 3,
      clearanceMm: 0.5,
      offsetMm: { x: 0, y: 0, z: 0 },
      connector: true,
    },
    {
      reference: 'U1',
      widthMm: 4,
      depthMm: 4,
      heightMm: 2,
      clearanceMm: 0.25,
      offsetMm: { x: 0, y: 0, z: 0 },
      connector: false,
    },
  ],
  renders: {
    width: 800,
    height: 600,
    quality: 'basic',
    preset: 'follow_plot_settings',
    views: [
      {
        id: 'top',
        side: 'top',
        background: 'opaque',
        perspective: false,
        rotate: '0,0,0',
        zoom: 1,
        pan: '0,0,0',
      },
      {
        id: 'bottom',
        side: 'bottom',
        background: 'opaque',
        perspective: false,
        rotate: '0,0,0',
        zoom: 1,
        pan: '0,0,0',
      },
      {
        id: 'isometric',
        side: 'top',
        background: 'transparent',
        perspective: false,
        rotate: '-45,0,45',
        zoom: 1,
        pan: '0,0,0',
      },
      {
        id: 'detail',
        side: 'top',
        background: 'transparent',
        perspective: false,
        rotate: '-20,0,25',
        zoom: 2,
        pan: '1,0,0',
      },
    ],
  },
};

function service(value: unknown = profile) {
  const exportArtifacts = vi.fn(() =>
    Promise.resolve({
      artifacts: [
        {
          path: 'renders/top.png',
          sha256: `sha256:${'b'.repeat(64)}`,
          bytes: 100,
          kind: 'render' as const,
          viewId: 'top',
          width: 800,
          height: 600,
        },
        {
          path: 'models/board.step',
          sha256: `sha256:${'c'.repeat(64)}`,
          bytes: 200,
          kind: 'step' as const,
        },
      ],
      tool: { name: 'kicad-cli' as const, version: '9.0.7' },
      manifestHash: `sha256:${'d'.repeat(64)}`,
    }),
  );
  return {
    instance: new MechanicalReviewService(
      { read: () => Promise.resolve(board) },
      { load: () => Promise.resolve(value) },
      { exportArtifacts },
    ),
    exportArtifacts,
  };
}

describe('MechanicalReviewService', () => {
  it('reports models, rotated bodies, collisions, keepouts, access, and holes', async () => {
    const { instance } = service();
    const report = await instance.review('board.kicad_pcb', 'enclosure.yaml', 'artifacts/3d');
    expect(report.passed).toBe(false);
    expect(report.bodies.find((item) => item.reference === 'J1')).toMatchObject({
      min: { x: 2, y: 3 },
    });
    expect(report.collisions).toContainEqual(expect.objectContaining({ left: 'J1', right: 'U1' }));
    expect(report.findings.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'MECHANICAL_MODEL_MISSING',
        'MECHANICAL_BODY_COLLISION',
        'MECHANICAL_KEEPOUT_COLLISION',
        'MECHANICAL_CABLE_ACCESS',
        'MECHANICAL_MOUNTING_HOLE_MISMATCH',
      ]),
    );
  });

  it('is deterministic and delegates controlled artifact settings', async () => {
    const first = service();
    const second = service();
    expect(
      await first.instance.review('board.kicad_pcb', 'enclosure.yaml', 'artifacts/3d'),
    ).toEqual(await second.instance.review('board.kicad_pcb', 'enclosure.yaml', 'artifacts/3d'));
    expect(first.exportArtifacts).toHaveBeenCalledWith(
      expect.objectContaining({ sourceHash: board.sourceHash, outputDirectory: 'artifacts/3d' }),
    );
  });

  it('rejects malformed versioned enclosure input', async () => {
    const { instance, exportArtifacts } = service({ name: '' });
    await expect(
      instance.review('board.kicad_pcb', 'bad.yaml', 'artifacts/3d'),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(exportArtifacts).not.toHaveBeenCalled();
  });
});
