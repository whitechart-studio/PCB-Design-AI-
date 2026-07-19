import { describe, expect, it } from 'vitest';
import type { SchematicReadModel } from '@pcb/contracts';
import { SchematicService } from './schematic-service.js';

const point = (x: number, y: number) => ({ x, y, unit: 'mm' as const });
const model: SchematicReadModel = {
  schemaVersion: '1.0',
  sourcePath: 'controller.kicad_sch',
  sourceHash: `sha256:${'a'.repeat(64)}`,
  kicadVersion: '20250114',
  sheets: [
    {
      id: 'root',
      name: 'Root',
      file: 'controller.kicad_sch',
      source: { path: 'controller.kicad_sch', uuid: 'root' },
    },
  ],
  symbols: [
    {
      id: 'r1',
      reference: 'R1',
      value: '4.7k',
      libraryId: 'Device:R',
      position: point(20, 20),
      source: { path: 'controller.kicad_sch', uuid: 'r1' },
      pins: [
        { number: '1', name: 'A', electricalType: 'passive', position: point(15, 20) },
        { number: '2', name: 'B', electricalType: 'passive', position: point(20, 25) },
      ],
    },
    {
      id: 'j1',
      reference: 'J1',
      value: 'DEBUG',
      libraryId: 'Connector:J',
      position: point(40, 20),
      source: { path: 'controller.kicad_sch', uuid: 'j1' },
      pins: [
        { number: '1', name: 'SCL', electricalType: 'bidirectional', position: point(35, 20) },
        { number: '2', name: 'GND', electricalType: 'power_in', position: point(45, 20) },
      ],
    },
  ],
  wires: [
    {
      id: 'w1',
      points: [point(15, 20), point(35, 20)],
      source: { path: 'controller.kicad_sch', uuid: 'w1' },
    },
    {
      id: 'w2',
      points: [point(20, 25), point(20, 30)],
      source: { path: 'controller.kicad_sch', uuid: 'w2' },
    },
  ],
  labels: [
    {
      id: 'l1',
      name: 'I2C_SCL',
      kind: 'global',
      position: point(15, 20),
      source: { path: 'controller.kicad_sch', uuid: 'l1' },
    },
    {
      id: 'l2',
      name: 'GND',
      kind: 'global',
      position: point(20, 30),
      source: { path: 'controller.kicad_sch', uuid: 'l2' },
    },
  ],
  junctions: [],
  diagnostics: [],
};

describe('SchematicService', () => {
  const service = new SchematicService({ read: () => Promise.resolve(model) });

  it('creates stable named nets and reports unconnected pins', async () => {
    const result = await service.netlist('controller.kicad_sch');
    expect(result.nets[0]).toMatchObject({ name: 'I2C_SCL', wireIds: ['w1'] });
    expect(result.nets[0]?.endpoints.map((pin) => `${pin.reference}.${pin.pinNumber}`)).toEqual([
      'J1.1',
      'R1.1',
    ]);
    expect(result.unconnectedPins).toHaveLength(1);
  });

  it('produces bounded deterministic engineering summaries', async () => {
    const result = await service.summary('controller.kicad_sch');
    expect(result.counts).toEqual({ sheets: 1, symbols: 2, nets: 2, pins: 4, unconnectedPins: 1 });
    expect(result.interfaces).toEqual(['I2C_SCL']);
    expect(result.powerRails).toEqual(['GND']);
    expect(result.components.map((component) => component.reference)).toEqual(['J1', 'R1']);
  });

  it('imports licensed reference layout grammar without silent construct loss', async () => {
    const referenceModel: SchematicReadModel = {
      ...model,
      drawingSheet: {
        paper: 'A3',
        title: 'Half bridge reference',
        revision: 'A',
        company: 'Reference Vendor',
        comments: ['Application-note fixture'],
      },
      labels: model.labels.map((label, index) => ({
        ...label,
        name: `HO${index + 1}`,
      })),
      diagnostics: [
        {
          code: 'SCH_UNSUPPORTED_CONSTRUCT',
          severity: 'warning',
          message: '1 bus construct(s) are preserved in the source but not normalized.',
        },
      ],
    };
    const result = await new SchematicService(
      { read: () => Promise.resolve(referenceModel) },
      () => new Date('2026-07-16T00:00:00.000Z'),
    ).reference('controller.kicad_sch', {
      source: 'vendor-application-note-1',
      license: 'review-only',
    });

    expect(result.provenance).toEqual({
      source: 'vendor-application-note-1',
      license: 'review-only',
      importedAt: '2026-07-16T00:00:00.000Z',
    });
    expect(result.layout).toMatchObject({
      orthogonalWireCount: 2,
      diagonalWireCount: 0,
      repeatedChannels: [{ stem: 'HO', members: ['HO1', 'HO2'] }],
    });
    expect(result.functionalBlocks.map((block) => block.id)).toEqual([
      'input-interface',
      'support',
    ]);
    expect(result.unsupportedConstructs).toHaveLength(1);
  });

  it('reports hierarchy tree, page order, and cross-sheet nets', async () => {
    const hierarchical = hierarchicalModel();
    const result = await new SchematicService({
      read: () => Promise.resolve(hierarchical),
    }).hierarchy('controller.kicad_sch');

    expect(result.valid).toBe(true);
    expect(result.rootSheetId).toBe('root');
    expect(result.pageOrder).toEqual(['root', 'sheet:power']);
    expect(result.sheets.map((sheet) => [sheet.name, sheet.depth, sheet.page])).toEqual([
      ['Root', 0, 1],
      ['Power', 1, 2],
    ]);
    expect(result.sheets.find((sheet) => sheet.id === 'sheet:power')).toMatchObject({
      componentCount: 1,
      globalLabelCount: 1,
      hierarchicalLabelCount: 1,
    });
    expect(result.crossSheetNets).toEqual([
      expect.objectContaining({
        name: 'I2C_SCL',
        kind: 'global',
        sheetIds: ['root', 'sheet:power'],
        connectedByNetlist: true,
      }),
    ]);
  });

  it('reports unresolved hierarchical labels without blocking the tree', async () => {
    const result = await new SchematicService({
      read: () => Promise.resolve(hierarchicalModel()),
    }).hierarchy('controller.kicad_sch');

    expect(result.valid).toBe(true);
    expect(result.unresolvedCrossSheetLabels).toEqual([
      {
        name: 'HV_EN',
        kind: 'hierarchical',
        sheetId: 'sheet:power',
        sheetFile: 'power.kicad_sch',
        labelCount: 1,
      },
    ]);
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'SCH_HIERARCHY_LABEL_UNRESOLVED',
          severity: 'warning',
          sheetId: 'sheet:power',
        }),
      ]),
    );
  });
});

function hierarchicalModel(): SchematicReadModel {
  return {
    ...model,
    sheets: [
      model.sheets[0]!,
      {
        id: 'sheet:power',
        name: 'Power',
        file: 'power.kicad_sch',
        parentId: 'root',
        source: { path: 'controller.kicad_sch', uuid: 'sheet:power' },
      },
    ],
    symbols: [
      ...model.symbols,
      {
        id: 'u2',
        reference: 'U2',
        value: 'Regulator',
        libraryId: 'Regulator:Demo',
        position: point(20, 60),
        source: { path: 'power.kicad_sch', uuid: 'u2' },
        pins: [{ number: '1', name: 'EN', electricalType: 'input', position: point(15, 60) }],
      },
    ],
    wires: [
      ...model.wires,
      {
        id: 'w3',
        points: [point(15, 60), point(25, 60)],
        source: { path: 'power.kicad_sch', uuid: 'w3' },
      },
    ],
    labels: [
      ...model.labels,
      {
        id: 'l3',
        name: 'I2C_SCL',
        kind: 'global',
        position: point(25, 60),
        source: { path: 'power.kicad_sch', uuid: 'l3' },
      },
      {
        id: 'l4',
        name: 'HV_EN',
        kind: 'hierarchical',
        position: point(30, 60),
        source: { path: 'power.kicad_sch', uuid: 'l4' },
      },
    ],
  };
}
