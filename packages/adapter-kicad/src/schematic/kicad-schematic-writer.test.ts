import { describe, expect, it } from 'vitest';
import type { SchematicIntent } from '@pcb/contracts';
import type { AssetReaderPort, AssetWriterPort } from '@pcb/core';
import { SchematicService } from '@pcb/core';
import { KicadSchematicReader } from './kicad-schematic-reader.js';
import { KicadSchematicWriter } from './kicad-schematic-writer.js';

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
    expect(written).toContain('(comment 5 "SourceRevision: test-rev")');
    expect(written).toContain('(comment 6 "Worksheet: templates/professional.kicad_wks")');
    expect(written).toContain('(shape input)');
    expect(written).toContain('(effects (font (size 1.27 1.27)) (justify left))');
    expect(written).not.toContain('(body_style');
    expect(written).toContain('(symbol "ESP32_1_1"');
  });

  it('writes nested hierarchical sheets that the reader parses recursively', async () => {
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
      components: intent.components.map((component) => ({
        ...component,
        sheetId: 'sheet:regulator',
      })),
    };

    const assets = new MemoryAssets();
    const result = await new KicadSchematicWriter(assets).write(hierarchicalIntent, 'out');
    expect(result.writtenFiles.sort()).toEqual([
      'out/main.kicad_sch',
      'out/power.kicad_sch',
      'out/regulator.kicad_sch',
    ]);
    expect(assets.files.get('out/main.kicad_sch')).toContain(
      '(property "Sheetfile" "power.kicad_sch")',
    );
    expect(assets.files.get('out/main.kicad_sch')).toContain('(page "1")');
    expect(assets.files.get('out/power.kicad_sch')).toContain(
      '(property "Sheetfile" "regulator.kicad_sch")',
    );
    expect(assets.files.get('out/power.kicad_sch')).toContain('(page "2")');

    const service = new SchematicService(new KicadSchematicReader(assets));
    const model = await service.inspect('out/main.kicad_sch');
    expect(model.sheets.map((sheet) => sheet.name)).toEqual(
      expect.arrayContaining(['Power', 'Regulator']),
    );
    const netlist = await service.netlist('out/main.kicad_sch');
    expect(netlist.nets.find((net) => net.name === 'RST')?.endpoints).toHaveLength(2);
  });
});
