import { describe, expect, it } from 'vitest';
import type { BoardAnalysisProfile, BoardReadModel } from '@pcb/contracts';
import { BoardAnalysisService } from './board-analysis-service.js';

const point = (x: number, y: number) => ({ x, y, unit: 'mm' as const });
const source = (uuid: string) => ({ path: `/${uuid}`, uuid });
const board: BoardReadModel = {
  schemaVersion: '1.0',
  sourcePath: 'board.kicad_pcb',
  sourceHash: `sha256:${'a'.repeat(64)}`,
  kicadVersion: '9.0',
  thicknessMm: 1.6,
  layers: [
    { id: 0, name: 'F.Cu', type: 'signal', copper: true },
    { id: 31, name: 'B.Cu', type: 'signal', copper: true },
  ],
  nets: [
    { id: 0, name: '' },
    { id: 1, name: 'VBUS' },
    { id: 2, name: 'CLK' },
    { id: 3, name: 'GND' },
    { id: 4, name: 'UNROUTED' },
  ],
  footprints: [
    {
      id: 'u1',
      libraryId: 'Test:U',
      reference: 'U1',
      value: 'MCU',
      layer: 'F.Cu',
      position: point(5, 5),
      source: source('u1'),
      pads: [
        {
          id: 'p1',
          number: '1',
          type: 'thru_hole',
          shape: 'circle',
          position: point(5, 5),
          size: { x: 1, y: 1, unit: 'mm' },
          drillMm: 0.5,
          netId: 4,
          source: source('p1'),
        },
        {
          id: 'p2',
          number: '2',
          type: 'thru_hole',
          shape: 'circle',
          position: point(8, 5),
          size: { x: 1, y: 1, unit: 'mm' },
          drillMm: 0.5,
          netId: 4,
          source: source('p2'),
        },
      ],
    },
  ],
  tracks: [
    {
      id: 'power-wide',
      start: point(1, 1),
      end: point(10, 1),
      widthMm: 1,
      layer: 'F.Cu',
      netId: 1,
      source: source('power-wide'),
    },
    {
      id: 'power-neck',
      start: point(10, 1),
      end: point(18, 1),
      widthMm: 0.1,
      layer: 'F.Cu',
      netId: 1,
      source: source('power-neck'),
    },
    {
      id: 'clock',
      start: point(0.2, 2),
      end: point(19, 18),
      widthMm: 0.2,
      layer: 'F.Cu',
      netId: 2,
      source: source('clock'),
    },
    {
      id: 'ground',
      start: point(1, 3),
      end: point(18, 3),
      widthMm: 0.5,
      layer: 'F.Cu',
      netId: 3,
      source: source('ground'),
    },
  ],
  vias: [
    {
      id: 'v1',
      position: point(6, 6),
      sizeMm: 0.6,
      drillMm: 0.3,
      layers: ['F.Cu', 'B.Cu'],
      netId: 2,
      source: source('v1'),
    },
    {
      id: 'v2',
      position: point(7, 7),
      sizeMm: 0.6,
      drillMm: 0.3,
      layers: ['F.Cu', 'B.Cu'],
      netId: 2,
      source: source('v2'),
    },
  ],
  zones: [],
  graphics: [
    {
      id: 'edge',
      kind: 'rect',
      layer: 'Edge.Cuts',
      points: [point(0, 0), point(20, 20)],
      source: source('edge'),
    },
  ],
  groups: [],
  dimensions: [],
  rules: { netClasses: [] },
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
        copperWeightOz: 1,
      },
      {
        name: 'B.Cu',
        type: 'copper',
        thicknessMm: 0.035,
        material: null,
        epsilonR: null,
        lossTangent: null,
        copperWeightOz: 1,
      },
    ],
  },
  diagnostics: [],
};

const profile: BoardAnalysisProfile = {
  schemaVersion: '1.0',
  name: 'industrial',
  assumptions: ['Enclosure shielding is not modelled.'],
  limits: {
    maximumViaCount: 1,
    minimumNeckdownRatio: 0.5,
    minimumEdgeDistanceMm: 1,
    maximumEstimatedTemperatureRiseC: 10,
    maximumLoopProxyMm2: 100,
    minimumClearanceMmPerVolt: 0.01,
    minimumSensitiveSeparationMm: 1,
  },
  nets: [
    { net: 'VBUS', role: 'power', expectedCurrentA: 8, voltageV: 48, referenceNets: [] },
    {
      net: 'CLK',
      role: 'clock',
      voltageV: 3.3,
      maximumLengthMm: 10,
      maximumViaCount: 1,
      referenceNets: ['GND'],
    },
    { net: 'GND', role: 'ground', voltageV: 0, referenceNets: [] },
  ],
};

function create(value: unknown = profile, model: BoardReadModel = board) {
  return new BoardAnalysisService(
    { read: () => Promise.resolve(model) },
    { load: () => Promise.resolve(value) },
  );
}

describe('BoardAnalysisService', () => {
  it('reports geometry-linked routing, power, EMC, and return-path evidence', async () => {
    const report = await create().analyze('board.kicad_pcb', 'analysis.yaml');
    expect(report.readOnly).toBe(true);
    expect(report.passed).toBe(false);
    expect(report.findings.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'ROUTING_UNROUTED_NET',
        'ROUTING_NECKDOWN',
        'ROUTING_VIA_COUNT',
        'ROUTING_LENGTH',
        'POWER_CURRENT_CAPACITY_ESTIMATE',
        'EMC_EDGE_COUPLING',
        'EMC_LOOP_AREA_PROXY',
        'RETURN_PATH_ZONE_EVIDENCE',
        'THERMAL_TEMPERATURE_RISE_ESTIMATE',
      ]),
    );
    expect(report.findings.every((item) => item.rationale && item.confidence && item.method)).toBe(
      true,
    );
    expect(
      report.nets.find((item) => item.net === 'VBUS')?.estimatedTemperatureRiseC,
    ).toBeGreaterThan(0);
  });

  it('is deterministic and preserves explicit assumptions', async () => {
    const first = await create().analyze('board.kicad_pcb', 'analysis.yaml');
    const second = await create().analyze('board.kicad_pcb', 'analysis.yaml');
    expect(second).toEqual(first);
    expect(first.assumptions).toContain('Enclosure shielding is not modelled.');
  });

  it('rejects malformed profiles through the controlled error boundary', async () => {
    await expect(create({ name: '' }).analyze('board.kicad_pcb', 'bad.yaml')).rejects.toMatchObject(
      { code: 'INVALID_REQUEST' },
    );
  });

  it('reports profile nets that do not exist', async () => {
    const report = await create({
      ...profile,
      nets: [...profile.nets, { net: 'MISSING', role: 'general', referenceNets: [] }],
    }).analyze('board.kicad_pcb', 'analysis.yaml');
    expect(report.findings).toContainEqual(
      expect.objectContaining({ code: 'ANALYSIS_NET_NOT_FOUND', net: 'MISSING' }),
    );
  });
});
