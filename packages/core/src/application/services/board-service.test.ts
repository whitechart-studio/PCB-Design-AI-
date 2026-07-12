import { describe, expect, it } from 'vitest';
import type { BoardReadModel } from '@pcb/contracts';
import { BoardService } from './board-service.js';

const source = { path: 'board.kicad_pcb', uuid: 'id' };
const point = (x: number, y: number) => ({ x, y, unit: 'mm' as const });
const board: BoardReadModel = {
  schemaVersion: '1.0',
  sourcePath: 'board.kicad_pcb',
  sourceHash: `sha256:${'a'.repeat(64)}`,
  kicadVersion: '20241229',
  thicknessMm: 1.6,
  layers: [
    { id: 0, name: 'F.Cu', type: 'signal', copper: true },
    { id: 4, name: 'In1.Cu', type: 'power', copper: true },
    { id: 6, name: 'In2.Cu', type: 'power', copper: true },
    { id: 2, name: 'B.Cu', type: 'signal', copper: true },
  ],
  nets: [
    { id: 0, name: '' },
    { id: 1, name: 'GND' },
  ],
  footprints: [],
  tracks: [],
  vias: [],
  groups: [],
  dimensions: [],
  zones: [
    {
      id: 'keepout',
      netId: 0,
      netName: '',
      layers: ['F.Cu', 'B.Cu'],
      keepout: true,
      polygon: [point(30, 20), point(40, 20), point(40, 30), point(30, 30)],
      source,
    },
  ],
  graphics: [
    {
      id: 'outer',
      kind: 'rect',
      layer: 'Edge.Cuts',
      points: [point(10, 10), point(70, 50)],
      source,
    },
    {
      id: 'cutout',
      kind: 'circle',
      layer: 'Edge.Cuts',
      points: [point(20, 20), point(22, 20)],
      source,
    },
  ],
  rules: { netClasses: [{ name: 'Default', nets: ['GND'] }] },
  stackup: {
    finish: 'ENIG',
    layers: [
      {
        name: 'F.Cu',
        type: 'copper',
        thicknessMm: 0.035,
        material: null,
        epsilonR: null,
        lossTangent: null,
        copperWeightOz: 1.006,
      },
      {
        name: 'dielectric 1',
        type: 'core',
        thicknessMm: 1.53,
        material: 'FR4',
        epsilonR: 4.2,
        lossTangent: 0.02,
        copperWeightOz: null,
      },
      {
        name: 'B.Cu',
        type: 'copper',
        thicknessMm: 0.035,
        material: null,
        epsilonR: null,
        lossTangent: null,
        copperWeightOz: 1.006,
      },
    ],
  },
  diagnostics: [],
};

describe('BoardService', () => {
  const documents = {
    load: (path: string) =>
      Promise.resolve(
        path.includes('requirements')
          ? {
              schemaVersion: '1.0',
              maximumWidthMm: 60,
              maximumHeightMm: 40,
              maximumThicknessMm: 1.6,
              minimumEdgeClearanceMm: 1,
            }
          : path.includes('intent')
            ? {
                schemaVersion: '1.0',
                constraints: [
                  {
                    netClass: 'Default',
                    impedanceOhms: 50,
                    tolerancePercent: 10,
                    layers: ['F.Cu'],
                  },
                ],
              }
            : {
                schemaVersion: '1.0',
                name: 'Fab',
                supportedLayerCounts: [4],
                minimumThicknessMm: 1.5,
                maximumThicknessMm: 1.7,
                supportedMaterials: ['FR4'],
                supportedFinishes: ['ENIG'],
                thicknessToleranceMm: 0.01,
              },
      ),
  };
  const service = new BoardService({ read: () => Promise.resolve(board) }, documents);
  it('calculates bounds, area, cutouts, and keepouts', async () => {
    const result = await service.mechanical('board.kicad_pcb', 'requirements.yaml');
    expect(result).toMatchObject({
      validOutline: true,
      widthMm: 60,
      heightMm: 40,
      contourCount: 2,
      cutoutCount: 1,
    });
    expect(result.areaMm2).toBeCloseTo(2400 - Math.PI * 4);
    expect(result.keepouts).toHaveLength(1);
  });
  it('validates thickness, fabricator capability, and impedance mappings', async () => {
    const result = await service.stackup('board.kicad_pcb', 'intent.yaml', 'profile.yaml');
    expect(result).toMatchObject({
      valid: true,
      copperLayerCount: 4,
      calculatedThicknessMm: 1.6,
      thicknessDeltaMm: 0,
    });
    expect(result.impedanceIntents[0]).toMatchObject({ netClass: 'Default', impedanceOhms: 50 });
  });

  it('reports open outlines and enclosure violations without losing holes', async () => {
    const constrained = new BoardService(
      {
        read: () =>
          Promise.resolve({
            ...board,
            footprints: [
              {
                id: 'h1',
                libraryId: 'MountingHole',
                reference: 'H1',
                value: 'Hole',
                layer: 'F.Cu',
                position: point(10.2, 10.2),
                source,
                pads: [
                  {
                    id: 'hole-pad',
                    number: '',
                    type: 'np_thru_hole',
                    shape: 'circle',
                    position: point(10.2, 10.2),
                    drillMm: 3.2,
                    source,
                  },
                ],
              },
            ],
            graphics: [
              ...board.graphics,
              {
                id: 'open',
                kind: 'line' as const,
                layer: 'Edge.Cuts',
                points: [point(0, 0), point(1, 0)],
                source,
              },
              {
                id: 'rounded-corner',
                kind: 'arc' as const,
                layer: 'Edge.Cuts',
                points: [point(1, 0), point(1.5, 0.5), point(2, 0)],
                source,
              },
            ],
          }),
      },
      {
        load: () =>
          Promise.resolve({
            schemaVersion: '1.0',
            maximumWidthMm: 50,
            maximumHeightMm: 30,
            maximumThicknessMm: 1.5,
            minimumEdgeClearanceMm: 1,
          }),
      },
    );
    const result = await constrained.mechanical('board.kicad_pcb', 'requirements.yaml');
    expect(result.validOutline).toBe(false);
    expect(result.mountingHoles).toHaveLength(1);
    expect(result.findings.map((finding) => finding.code)).toEqual(
      expect.arrayContaining([
        'PCB_OUTLINE_OPEN',
        'PCB_OUTLINE_ARC_UNSUPPORTED',
        'PCB_WIDTH_EXCEEDED',
        'PCB_HEIGHT_EXCEEDED',
        'PCB_THICKNESS_EXCEEDED',
        'PCB_EDGE_CLEARANCE',
      ]),
    );
  });

  it('reports invalid impedance and fabricator combinations', async () => {
    const service = new BoardService(
      { read: () => Promise.resolve(board) },
      {
        load: (path: string) =>
          Promise.resolve(
            path.includes('intent')
              ? {
                  schemaVersion: '1.0',
                  constraints: [
                    {
                      netClass: 'USB',
                      impedanceOhms: 90,
                      tolerancePercent: 10,
                      layers: ['Missing.Cu'],
                    },
                  ],
                }
              : {
                  schemaVersion: '1.0',
                  name: 'Two Layer Fab',
                  supportedLayerCounts: [2],
                  minimumThicknessMm: 0.8,
                  maximumThicknessMm: 1.2,
                  supportedMaterials: ['Rogers'],
                  supportedFinishes: ['HASL'],
                  thicknessToleranceMm: 0.01,
                },
          ),
      },
    );
    const result = await service.stackup('board.kicad_pcb', 'intent.yaml', 'profile.yaml');
    expect(result.valid).toBe(false);
    expect(result.findings.map((finding) => finding.code)).toEqual(
      expect.arrayContaining([
        'IMPEDANCE_NETCLASS_MISSING',
        'IMPEDANCE_LAYER_INVALID',
        'FAB_LAYER_COUNT_UNSUPPORTED',
        'FAB_THICKNESS_UNSUPPORTED',
        'FAB_MATERIAL_UNSUPPORTED',
        'FAB_FINISH_UNSUPPORTED',
      ]),
    );
  });

  it('rejects malformed analysis documents', async () => {
    const invalid = new BoardService(
      { read: () => Promise.resolve(board) },
      { load: () => Promise.resolve({ schemaVersion: '1.0', maximumWidthMm: -1 }) },
    );
    await expect(invalid.mechanical('board.kicad_pcb', 'bad.yaml')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
  });
});
