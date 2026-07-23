import { describe, expect, it } from 'vitest';
import type {
  SchematicIntent,
  SchematicKnowledgeCatalog,
  SymbolCatalogRecord,
} from '@pcb/contracts';
import type { AssetReaderPort, AssetWriterPort } from '@pcb/core';
import { buildWritePreview, SchematicService } from '@pcb/core';
import { KicadSchematicReader } from './kicad-schematic-reader.js';
import { KicadSchematicWriter } from './kicad-schematic-writer.js';

const fingerprint = `sha256:${'a'.repeat(64)}`;

class MemoryAssets implements AssetReaderPort, AssetWriterPort {
  files = new Map<string, string>();
  readText(path: string): Promise<string> {
    const value = this.files.get(path);
    if (value === undefined) throw new Error(`missing ${path}`);
    return Promise.resolve(value);
  }
  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.files.has(path));
  }
  writeText(path: string, content: string): Promise<void> {
    this.files.set(path, content);
    return Promise.resolve();
  }
}

const intent: SchematicIntent = {
  schemaVersion: '1.0',
  id: 'intent:writer-test',
  title: 'Writer test',
  drawingSheet: {
    paper: 'A3',
    title: 'Writer test schematic',
    revision: 'A',
    date: '2026-07-16',
    company: 'WhiteChart Studio',
    engineer: 'Codex',
    project: 'PCB Design AI',
    sourceRevision: 'test-rev',
    template: 'templates/professional.kicad_wks',
    fields: { Orderable: 'N/A' },
  },
  unallocatedRequirementIds: [],
  sheets: [
    { id: 'sheet:root', name: 'Root', file: 'main.kicad_sch', requirementIds: [], evidenceIds: [] },
  ],
  components: [
    {
      id: 'component:u1',
      reference: 'U1',
      value: 'MCU',
      sheetId: 'sheet:root',
      symbol: {
        assetId: 'MCU:ESP32',
        revision: '1',
        fingerprint: `sha256:${'a'.repeat(64)}`,
        validationManifestId: 'manifest:mcu',
      },
      footprint: {
        assetId: 'footprint:mcu',
        revision: '1',
        fingerprint: `sha256:${'b'.repeat(64)}`,
        validationManifestId: 'manifest:mcu-footprint',
      },
      fields: { KiCadSymbol: 'MCU:ESP32' },
      pins: [
        {
          number: '1',
          name: 'EN',
          electricalType: 'input',
          requiredNetId: 'net:rst',
          noConnect: false,
        },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'component:r1',
      reference: 'R1',
      value: '10k',
      sheetId: 'sheet:root',
      symbol: {
        assetId: 'Device:R',
        revision: '1',
        fingerprint: `sha256:${'c'.repeat(64)}`,
        validationManifestId: 'manifest:r',
      },
      footprint: {
        assetId: 'footprint:0402',
        revision: '1',
        fingerprint: `sha256:${'d'.repeat(64)}`,
        validationManifestId: 'manifest:r-footprint',
      },
      fields: { KiCadSymbol: 'Device:R' },
      pins: [
        {
          number: '1',
          name: 'A',
          electricalType: 'passive',
          requiredNetId: 'net:3v3',
          noConnect: false,
        },
        {
          number: '2',
          name: 'B',
          electricalType: 'passive',
          requiredNetId: 'net:rst',
          noConnect: false,
        },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  nets: [
    {
      id: 'net:3v3',
      name: '3V3',
      domain: 'power',
      required: true,
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'net:rst',
      name: 'RST',
      domain: 'reset',
      required: true,
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  connections: [
    {
      id: 'connection:rail',
      netId: 'net:3v3',
      endpoints: [{ componentId: 'component:r1', pinNumber: '1' }],
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'connection:rst',
      netId: 'net:rst',
      endpoints: [
        { componentId: 'component:u1', pinNumber: '1' },
        { componentId: 'component:r1', pinNumber: '2' },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  supportCircuits: [],
  layoutHints: [],
  approvalGates: [],
};

const professionalIntent: SchematicIntent = {
  ...intent,
  id: 'intent:professional-writer-test',
  title: 'Professional writer test',
  components: [
    {
      id: 'component:j1',
      reference: 'J1',
      value: 'Input connector',
      sheetId: 'sheet:root',
      symbol: asset('symbol:connector'),
      footprint: asset('footprint:connector'),
      fields: {},
      pins: [
        { number: '1', name: 'VIN', requiredNetId: 'net:vin', noConnect: false },
        { number: '2', name: 'GND', requiredNetId: 'net:gnd', noConnect: false },
        { number: '3', name: 'EN', requiredNetId: 'net:enable', noConnect: false },
        { number: '4', name: 'LOCAL', requiredNetId: 'net:local', noConnect: false },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'component:u1',
      reference: 'U1',
      value: 'Gate driver',
      sheetId: 'sheet:root',
      symbol: asset('symbol:driver'),
      footprint: asset('footprint:driver'),
      fields: {},
      pins: [
        { number: '1', name: 'VDD', requiredNetId: 'net:vin', noConnect: false },
        { number: '2', name: 'GND', requiredNetId: 'net:gnd', noConnect: false },
        { number: '3', name: 'PWM', requiredNetId: 'net:local', noConnect: false },
        { number: '4', name: 'EN', requiredNetId: 'net:enable', noConnect: false },
        { number: '5', name: 'NC', noConnect: true },
        { number: '6', name: 'SW', requiredNetId: 'net:sw', noConnect: false },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'component:q1',
      reference: 'Q1',
      value: 'Power MOSFET',
      sheetId: 'sheet:root',
      symbol: asset('symbol:mosfet'),
      footprint: asset('footprint:mosfet'),
      fields: {},
      pins: [
        { number: '1', name: 'G', requiredNetId: 'net:local', noConnect: false },
        { number: '2', name: 'S', requiredNetId: 'net:gnd', noConnect: false },
        { number: '3', name: 'D', requiredNetId: 'net:sw', noConnect: false },
        { number: '4', name: 'EN', requiredNetId: 'net:enable', noConnect: false },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'component:tp1',
      reference: 'TP1',
      value: 'Enable test point',
      sheetId: 'sheet:root',
      symbol: asset('symbol:testpoint'),
      footprint: asset('footprint:testpoint'),
      fields: {},
      pins: [{ number: '1', name: 'EN', requiredNetId: 'net:enable', noConnect: false }],
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  nets: [
    {
      id: 'net:vin',
      name: 'VIN',
      domain: 'power',
      required: true,
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'net:gnd',
      name: 'GND',
      domain: 'ground',
      required: true,
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'net:local',
      name: 'LOCAL',
      domain: 'signal',
      required: true,
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'net:enable',
      name: 'EN',
      domain: 'reset',
      required: true,
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'net:sw',
      name: 'SW',
      domain: 'signal',
      required: false,
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  connections: [
    {
      id: 'connection:vin',
      netId: 'net:vin',
      endpoints: [
        { componentId: 'component:j1', pinNumber: '1' },
        { componentId: 'component:u1', pinNumber: '1' },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'connection:gnd',
      netId: 'net:gnd',
      endpoints: [
        { componentId: 'component:j1', pinNumber: '2' },
        { componentId: 'component:u1', pinNumber: '2' },
        { componentId: 'component:q1', pinNumber: '2' },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'connection:local',
      netId: 'net:local',
      endpoints: [
        { componentId: 'component:j1', pinNumber: '4' },
        { componentId: 'component:u1', pinNumber: '3' },
        { componentId: 'component:q1', pinNumber: '1' },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'connection:enable',
      netId: 'net:enable',
      endpoints: [
        { componentId: 'component:j1', pinNumber: '3' },
        { componentId: 'component:u1', pinNumber: '4' },
        { componentId: 'component:q1', pinNumber: '4' },
        { componentId: 'component:tp1', pinNumber: '1' },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'connection:sw',
      netId: 'net:sw',
      endpoints: [
        { componentId: 'component:u1', pinNumber: '6' },
        { componentId: 'component:q1', pinNumber: '3' },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
  ],
};

describe('KicadSchematicWriter', () => {
  it('writes deterministic KiCad schematics that the reader can parse into nets', async () => {
    const assets = new MemoryAssets();
    const result = await new KicadSchematicWriter(assets).write(intent, 'out');
    expect(result).toMatchObject({ rootPath: 'out/main.kicad_sch', deterministic: true });
    const service = new SchematicService(new KicadSchematicReader(assets));
    const netlist = await service.netlist('out/main.kicad_sch');
    expect(netlist.nets.map((net) => net.name).sort()).toEqual(['3V3', 'RST']);
    expect(netlist.nets.find((net) => net.name === 'RST')?.endpoints).toHaveLength(2);
    const secondAssets = new MemoryAssets();
    await new KicadSchematicWriter(secondAssets).write(intent, 'out');
    expect(secondAssets.files.get('out/main.kicad_sch')).toEqual(
      assets.files.get('out/main.kicad_sch'),
    );
    const written = assets.files.get('out/main.kicad_sch')!;
    expect(written).toContain('(paper "A3")');
    expect(written).toContain('(title "Writer test schematic")');
    expect(written).toContain('(date "2026-07-16")');
    expect(written).toContain('(rev "A")');
    expect(written).toContain('(company "WhiteChart Studio")');
    expect(written).toContain('(comment 1 "Engineer: Codex")');
    expect(written).toContain('(comment 5 "SheetCount: 1")');
    expect(written).toContain('(comment 6 "SheetPage: 1")');
    expect(written).toContain('(comment 7 "SourceRevision: test-rev")');
    expect(written).toContain('(comment 8 "Worksheet: templates/professional.kicad_wks")');
    expect(written).toContain('(shape input)');
    expect(written).toContain('(effects (font (size 1.27 1.27)) (justify left))');
    expect(written).not.toContain('(body_style');
    expect(written).toContain('(symbol "ESP32_1_1"');
  });

  it('writes preview placement, route labels, domains, and no-connect markers', async () => {
    const assets = new MemoryAssets();
    const preview = buildWritePreview(professionalIntent);
    expect(preview.valid).toBe(true);
    expect(preview.findings).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ severity: 'error' })]),
    );

    await new KicadSchematicWriter(assets).write(professionalIntent, 'out', preview);

    const written = assets.files.get('out/main.kicad_sch')!;
    expect(written).toContain('(lib_id "Generated:connector")\n    (at 20 35 0)');
    expect(written).toContain('(lib_id "Generated:driver")\n    (at 100 53 0)');
    expect(written).toContain('(lib_id "Generated:mosfet")\n    (at 180 35 0)');
    expect(written).toContain('(global_label "VIN"');
    expect(written).toContain('(text "NetDomain: power"');
    expect(written).toContain('(global_label "GND"');
    expect(written).toContain('(text "NetDomain: ground"');
    expect(written).toContain('(label "LOCAL"');
    expect(written).toContain('(global_label "EN"');
    expect(written).toContain('(text "NetDomain: signal"');
    expect(written).toContain('(no_connect (at 95 60.5)');
    expect(written).toMatch(/\(wire \(pts \(xy [^)]+\) \(xy [^)]+\)\)/);
  });

  it('writes catalog-backed KiCad symbol geometry from the preview contract', async () => {
    const assets = new MemoryAssets();
    const preview = buildWritePreview(intent, catalogForIntent);
    expect(preview.valid).toBe(true);
    expect(preview.placementPlan.componentPlacements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          componentId: 'component:u1',
          libraryId: 'MCU:ESP32',
          geometrySource: 'catalog',
          pinPlacements: [
            expect.objectContaining({ number: '1', xMm: -10, yMm: 2.54, lengthMm: 5.08 }),
          ],
        }),
      ]),
    );

    await new KicadSchematicWriter(assets).write(intent, 'out', preview);

    const written = assets.files.get('out/main.kicad_sch')!;
    expect(written).toContain('(lib_id "MCU:ESP32")\n    (at 100 35 0)');
    expect(written).toContain(
      '(pin input line\n          (at -10 2.54 0)\n          (length 5.08)',
    );
    expect(written).toContain('(wire (pts (xy 90 37.54) (xy 82 37.54))');
    expect(written).toContain('(wire (pts (xy 60 9.92) (xy 60 1.92))');
    expect(written).toContain('(wire (pts (xy 60 20.08) (xy 60 28.08))');
  });

  it('writes nested hierarchical sheets that the reader parses recursively', async () => {
    const rootConnector = {
      id: 'component:j1',
      reference: 'J1',
      value: 'Root connector',
      sheetId: 'sheet:root',
      symbol: asset('symbol:connector'),
      footprint: asset('footprint:connector'),
      fields: {},
      pins: [
        { number: '1', name: '3V3', requiredNetId: 'net:3v3', noConnect: false },
        { number: '2', name: 'RST', requiredNetId: 'net:rst', noConnect: false },
        { number: '3', name: 'SIG', requiredNetId: 'net:sig', noConnect: false },
      ],
      requirementIds: [],
      evidenceIds: [],
    };
    const hierarchicalIntent: SchematicIntent = {
      ...intent,
      id: 'intent:hierarchical-writer-test',
      sheets: [
        {
          id: 'sheet:root',
          name: 'Root',
          file: 'main.kicad_sch',
          requirementIds: [],
          evidenceIds: [],
        },
        {
          id: 'sheet:power',
          name: 'Power',
          file: 'power.kicad_sch',
          parentId: 'sheet:root',
          requirementIds: [],
          evidenceIds: [],
        },
        {
          id: 'sheet:regulator',
          name: 'Regulator',
          file: 'regulator.kicad_sch',
          parentId: 'sheet:power',
          requirementIds: [],
          evidenceIds: [],
        },
      ],
      components: intent.components
        .map((component) => ({
          ...component,
          sheetId: 'sheet:regulator',
          pins:
            component.id === 'component:u1'
              ? [
                  ...component.pins,
                  { number: '2', name: 'SIG', requiredNetId: 'net:sig', noConnect: false },
                ]
              : component.pins,
        }))
        .concat(rootConnector),
      nets: [
        ...intent.nets,
        {
          id: 'net:sig',
          name: 'SIG',
          domain: 'signal',
          required: true,
          requirementIds: [],
          evidenceIds: [],
        },
      ],
      connections: intent.connections
        .map((connection) =>
          connection.netId === 'net:3v3'
            ? {
                ...connection,
                endpoints: [
                  ...connection.endpoints,
                  { componentId: 'component:j1', pinNumber: '1' },
                ],
              }
            : connection.netId === 'net:rst'
              ? {
                  ...connection,
                  endpoints: [
                    ...connection.endpoints,
                    { componentId: 'component:j1', pinNumber: '2' },
                  ],
                }
              : connection,
        )
        .concat({
          id: 'connection:sig',
          netId: 'net:sig',
          endpoints: [
            { componentId: 'component:u1', pinNumber: '2' },
            { componentId: 'component:j1', pinNumber: '3' },
          ],
          requirementIds: [],
          evidenceIds: [],
        }),
    };

    const assets = new MemoryAssets();
    const preview = buildWritePreview(hierarchicalIntent);
    expect(preview.hierarchyPlan.sheetPorts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sheetId: 'sheet:power', name: '3V3' }),
        expect.objectContaining({ sheetId: 'sheet:power', name: 'RST' }),
        expect.objectContaining({ sheetId: 'sheet:regulator', name: '3V3' }),
        expect.objectContaining({ sheetId: 'sheet:regulator', name: 'RST' }),
      ]),
    );
    const result = await new KicadSchematicWriter(assets).write(hierarchicalIntent, 'out');
    expect(result.writtenFiles.sort()).toEqual([
      'out/main.kicad_sch',
      'out/power.kicad_sch',
      'out/regulator.kicad_sch',
    ]);
    expect(assets.files.get('out/main.kicad_sch')).toContain(
      '(property "Sheetfile" "power.kicad_sch")',
    );
    expect(assets.files.get('out/main.kicad_sch')).toContain('(pin "3V3" input');
    expect(assets.files.get('out/main.kicad_sch')).toContain('(pin "RST" input');
    expect(assets.files.get('out/main.kicad_sch')).toContain('(pin "SIG" bidirectional');
    expect(assets.files.get('out/main.kicad_sch')).toContain('(at 70 135 0)');
    expect(assets.files.get('out/main.kicad_sch')).toContain('(wire (pts (xy 70 135) (xy 78 135))');
    expect(assets.files.get('out/main.kicad_sch')).toContain('(page "1")');
    expect(assets.files.get('out/power.kicad_sch')).toContain(
      '(property "Sheetfile" "regulator.kicad_sch")',
    );
    expect(assets.files.get('out/power.kicad_sch')).toContain('(pin "3V3" input');
    expect(assets.files.get('out/power.kicad_sch')).toContain('(global_label "3V3"');
    expect(assets.files.get('out/power.kicad_sch')).toContain('(global_label "RST"');
    expect(assets.files.get('out/regulator.kicad_sch')).toContain('(hierarchical_label "3V3"');
    expect(assets.files.get('out/regulator.kicad_sch')).toContain('(hierarchical_label "RST"');
    expect(assets.files.get('out/power.kicad_sch')).toContain('(page "2")');

    const service = new SchematicService(new KicadSchematicReader(assets));
    const model = await service.inspect('out/main.kicad_sch');
    expect(model.sheets.map((sheet) => sheet.name)).toEqual(
      expect.arrayContaining(['Power', 'Regulator']),
    );
    expect(model.labels).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: '3V3', kind: 'hierarchical' }),
        expect.objectContaining({ name: 'RST', kind: 'hierarchical' }),
      ]),
    );
    const hierarchy = await service.hierarchy('out/main.kicad_sch');
    expect(hierarchy.crossSheetNets.map((net) => net.name)).toEqual(
      expect.arrayContaining(['3V3', 'RST']),
    );
    expect(hierarchy.unresolvedCrossSheetLabels).toEqual([]);
    const netlist = await service.netlist('out/main.kicad_sch');
    expect(netlist.nets.find((net) => net.name === 'RST')?.endpoints).toHaveLength(1);
    expect(
      netlist.nets.some(
        (net) =>
          net.name === 'RST' &&
          net.endpoints.some((endpoint) => endpoint.reference === 'J1') &&
          net.aliases.includes('RST'),
      ),
    ).toBe(true);
  });
});

function asset(assetId: string) {
  return { assetId, revision: '1', fingerprint, validationManifestId: `manifest:${assetId}` };
}

const catalogForIntent: SchematicKnowledgeCatalog = {
  schemaVersion: '1.0',
  symbols: [
    catalogSymbol('symbol:mcu', 'MCU:ESP32', [
      {
        number: '1',
        name: 'EN',
        electricalType: 'input',
        xMm: -10,
        yMm: 2.54,
        angleDeg: 0,
        lengthMm: 5.08,
        graphicEndXmm: -4.92,
        graphicEndYmm: 2.54,
      },
    ]),
    catalogSymbol('symbol:r', 'Device:R', [
      {
        number: '1',
        name: 'A',
        electricalType: 'passive',
        xMm: 0,
        yMm: -5.08,
        angleDeg: 90,
        lengthMm: 2.54,
        graphicEndXmm: 0,
        graphicEndYmm: -2.54,
      },
      {
        number: '2',
        name: 'B',
        electricalType: 'passive',
        xMm: 0,
        yMm: 5.08,
        angleDeg: 270,
        lengthMm: 2.54,
        graphicEndXmm: 0,
        graphicEndYmm: 2.54,
      },
    ]),
  ],
  footprints: [],
  referencePatterns: [],
};

function catalogSymbol(
  id: string,
  libraryId: string,
  pins: Array<{
    number: string;
    name: string;
    electricalType: string;
    xMm: number;
    yMm: number;
    angleDeg: number;
    lengthMm: number;
    graphicEndXmm: number;
    graphicEndYmm: number;
  }>,
): SymbolCatalogRecord {
  const xs = pins.flatMap((pin) => [pin.xMm, pin.graphicEndXmm]);
  const ys = pins.flatMap((pin) => [pin.yMm, pin.graphicEndYmm]);
  return {
    schemaVersion: '1.0',
    id,
    libraryId,
    name: libraryId.split(':').at(-1) ?? libraryId,
    sourcePath: 'libraries/test.kicad_sym',
    sourceHash: fingerprint,
    aliases: [],
    properties: {},
    bounds: {
      minXmm: Math.min(...xs),
      minYmm: Math.min(...ys),
      maxXmm: Math.max(...xs),
      maxYmm: Math.max(...ys),
      widthMm: Math.max(...xs) - Math.min(...xs),
      heightMm: Math.max(...ys) - Math.min(...ys),
    },
    pins: pins.map((pin) => ({
      number: pin.number,
      name: pin.name,
      electricalType: pin.electricalType,
      unit: 1,
      hidden: false,
      geometry: {
        position: { xMm: pin.xMm, yMm: pin.yMm },
        angleDeg: pin.angleDeg,
        lengthMm: pin.lengthMm,
        connectionPoint: { xMm: pin.xMm, yMm: pin.yMm },
        graphicEnd: { xMm: pin.graphicEndXmm, yMm: pin.graphicEndYmm },
      },
      source: { path: 'libraries/test.kicad_sym', line: 1 },
    })),
  };
}
