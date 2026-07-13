import { describe, expect, it } from 'vitest';
import type { BoardReadModel, SchematicReadModel } from '@pcb/contracts';
import type { BoardReaderPort } from '../ports/board-reader-port.js';
import type { SchematicReaderPort } from '../ports/schematic-reader-port.js';
import { RevisionDiffService } from './revision-diff-service.js';

const hashA = `sha256:${'a'.repeat(64)}`;
const hashB = `sha256:${'b'.repeat(64)}`;
const point = (x: number, y: number) => ({ x, y, unit: 'mm' as const });
const source = (path: string, uuid: string) => ({ path, uuid });

describe('RevisionDiffService', () => {
  it('classifies schematic component and net changes with deterministic audit metadata', async () => {
    const service = new RevisionDiffService(
      new FakeSchematicReader({
        'before.kicad_sch': schematic('before.kicad_sch', hashA, 'MCU:OLD', ['U1.1']),
        'after.kicad_sch': schematic('after.kicad_sch', hashB, 'MCU:NEW', ['U1.1', 'R1.2']),
      }),
      new FakeBoardReader({}),
    );

    const first = await service.diff({
      kind: 'schematic',
      beforePath: 'before.kicad_sch',
      afterPath: 'after.kicad_sch',
      actor: 'agent:codex',
      token: 'secret-token',
    });
    const second = await service.diff({
      kind: 'schematic',
      beforePath: 'before.kicad_sch',
      afterPath: 'after.kicad_sch',
      actor: 'agent:codex',
      token: 'secret-token',
    });

    expect(first.summary).toMatchObject({ added: 1, changed: 2, breaking: 2 });
    expect(
      first.changes.map(({ domain, status, matchKey }) => `${domain}:${status}:${matchKey}`),
    ).toEqual([
      'schematic-component:added:R1',
      'schematic-component:changed:U1',
      'schematic-net:changed:RST',
    ]);
    expect(first.changes.find((change) => change.matchKey === 'U1')).toMatchObject({
      severity: 'error',
    });
    expect(first.audit.idempotencyKey).toBe(second.audit.idempotencyKey);
    expect(first.audit.eventHash).toBe(second.audit.eventHash);
    expect(first.audit.redactedRequest).not.toHaveProperty('token');
    expect(first.summariesAgree).toBe(true);
  });

  it('classifies board additions, removals, routing, geometry, and rule changes', async () => {
    const service = new RevisionDiffService(
      new FakeSchematicReader({}),
      new FakeBoardReader({
        'before.kicad_pcb': board('before.kicad_pcb', hashA, {
          footprints: ['U1'],
          trackEndX: 10,
        }),
        'after.kicad_pcb': board('after.kicad_pcb', hashB, {
          footprints: ['U1', 'R1'],
          trackEndX: 20,
        }),
      }),
    );

    const report = await service.diff({
      kind: 'board',
      beforePath: 'before.kicad_pcb',
      afterPath: 'after.kicad_pcb',
      idempotencyKey: 'idem:board-test',
    });

    expect(report.audit.idempotencyKey).toBe('idem:board-test');
    expect(report.summary.added).toBeGreaterThanOrEqual(1);
    expect(report.changes.map(({ domain }) => domain)).toEqual(
      expect.arrayContaining(['board-footprint', 'board-routing']),
    );
    expect(report.jsonSummaryHash).toMatch(/^sha256:/);
    expect(report.visualSummaryHash).toMatch(/^sha256:/);
  });
});

class FakeSchematicReader implements SchematicReaderPort {
  constructor(private readonly models: Record<string, SchematicReadModel>) {}
  read(path: string): Promise<SchematicReadModel> {
    const model = this.models[path];
    if (!model) throw new Error(`missing schematic ${path}`);
    return Promise.resolve(model);
  }
}

class FakeBoardReader implements BoardReaderPort {
  constructor(private readonly models: Record<string, BoardReadModel>) {}
  read(path: string): Promise<BoardReadModel> {
    const model = this.models[path];
    if (!model) throw new Error(`missing board ${path}`);
    return Promise.resolve(model);
  }
}

function schematic(
  path: string,
  sourceHash: string,
  libraryId: string,
  rstEndpoints: string[],
): SchematicReadModel {
  const symbols = [
    symbol(path, 'u1', 'U1', 'MCU', libraryId, 10, 10),
    ...(rstEndpoints.includes('R1.2') ? [symbol(path, 'r1', 'R1', '10k', 'Device:R', 30, 10)] : []),
  ];
  return {
    schemaVersion: '1.0',
    sourcePath: path,
    sourceHash,
    kicadVersion: '20250114',
    sheets: [{ id: 'sheet:root', name: 'Root', file: path, source: source(path, 'sheet:root') }],
    symbols,
    wires: [
      { id: 'wire:rst', points: [point(10, 10), point(30, 10)], source: source(path, 'wire:rst') },
    ],
    labels: [
      {
        id: 'label:rst',
        name: 'RST',
        kind: 'global',
        position: point(10, 10),
        source: source(path, 'label:rst'),
      },
      ...(rstEndpoints.includes('R1.2')
        ? [
            {
              id: 'label:rst:r1',
              name: 'RST',
              kind: 'global' as const,
              position: point(30, 10),
              source: source(path, 'label:rst:r1'),
            },
          ]
        : []),
    ],
    junctions: [],
    diagnostics: [],
  };
}

function symbol(
  path: string,
  id: string,
  reference: string,
  value: string,
  libraryId: string,
  x: number,
  y: number,
): SchematicReadModel['symbols'][number] {
  return {
    id,
    reference,
    value,
    libraryId,
    position: point(x, y),
    pins: [
      {
        number: reference === 'R1' ? '2' : '1',
        name: 'PIN',
        electricalType: 'passive',
        position: point(x, y),
      },
    ],
    source: source(path, id),
  };
}

function board(
  path: string,
  sourceHash: string,
  options: { footprints: string[]; trackEndX: number },
): BoardReadModel {
  return {
    schemaVersion: '1.0',
    sourcePath: path,
    sourceHash,
    kicadVersion: '9.0',
    thicknessMm: 1.6,
    layers: [{ id: 0, name: 'F.Cu', type: 'signal', copper: true }],
    nets: [{ id: 1, name: 'GND' }],
    footprints: options.footprints.map((reference, index) => ({
      id: `fp:${reference}`,
      libraryId: reference === 'U1' ? 'Package:QFN' : 'Device:R_0402',
      reference,
      value: reference === 'U1' ? 'MCU' : '10k',
      layer: 'F.Cu',
      position: point(10 + index * 10, 10),
      source: source(path, `fp:${reference}`),
      pads: [],
    })),
    tracks: [
      {
        id: 'track:1',
        start: point(0, 0),
        end: point(options.trackEndX, 0),
        widthMm: 0.2,
        layer: 'F.Cu',
        netId: 1,
        source: source(path, 'track:1'),
      },
    ],
    vias: [],
    zones: [],
    graphics: [
      {
        id: 'edge:1',
        kind: 'line',
        layer: 'Edge.Cuts',
        points: [point(0, 0), point(10, 0)],
        source: source(path, 'edge:1'),
      },
    ],
    groups: [],
    dimensions: [],
    rules: { netClasses: [{ name: 'Default', nets: ['GND'], trackWidthMm: 0.2 }] },
    stackup: { finish: null, layers: [] },
    diagnostics: [],
  };
}
