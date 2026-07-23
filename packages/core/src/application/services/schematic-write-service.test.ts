import { describe, expect, it } from 'vitest';
import type {
  FootprintCatalogRecord,
  LearnedReferenceSchematicPattern,
  SchematicIntent,
  SchematicKnowledgeCatalog,
  SchematicWriteResult,
  SymbolCatalogRecord,
} from '@pcb/contracts';
import type { SchematicKnowledgeStorePort } from '../ports/schematic-knowledge-store-port.js';
import type { SchematicWriterPort } from '../ports/schematic-writer-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { SchematicWriteService } from './schematic-write-service.js';

const fingerprint = `sha256:${'a'.repeat(64)}`;

const intent: SchematicIntent = {
  schemaVersion: '1.0',
  id: 'intent:write-service',
  title: 'Write service',
  drawingSheet: {
    paper: 'A3',
    title: 'Write service release',
    revision: 'A',
    date: '2026-07-16',
    company: 'WhiteChart Studio',
    engineer: 'Codex',
    project: 'PCB Design AI',
    sourceRevision: 'test-rev',
    fields: { Orderable: 'N/A' },
  },
  unallocatedRequirementIds: [],
  sheets: [
    { id: 'sheet:root', name: 'Root', file: 'main.kicad_sch', requirementIds: [], evidenceIds: [] },
    {
      id: 'sheet:power',
      name: 'Power',
      file: 'power.kicad_sch',
      parentId: 'sheet:root',
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  components: [
    {
      id: 'component:u1',
      reference: 'U1',
      value: 'MCU',
      sheetId: 'sheet:power',
      symbol: asset('symbol:mcu'),
      footprint: asset('footprint:mcu'),
      fields: {},
      pins: [{ number: '1', name: 'VIN', requiredNetId: 'net:vin', noConnect: false }],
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
  ],
  connections: [
    {
      id: 'connection:vin',
      netId: 'net:vin',
      endpoints: [{ componentId: 'component:u1', pinNumber: '1' }],
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  supportCircuits: [],
  layoutHints: [],
  approvalGates: [],
};

const layoutIntent: SchematicIntent = {
  schemaVersion: '1.0',
  id: 'intent:layout-preview',
  title: 'Layout preview',
  unallocatedRequirementIds: [],
  sheets: [
    { id: 'sheet:root', name: 'Root', file: 'main.kicad_sch', requirementIds: [], evidenceIds: [] },
  ],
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
        { number: '3', name: 'PWM', requiredNetId: 'net:pwm', noConnect: false },
        { number: '4', name: 'EN', requiredNetId: 'net:enable', noConnect: false },
        { number: '5', name: 'NC', noConnect: true },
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
        { number: '1', name: 'G', requiredNetId: 'net:pwm', noConnect: false },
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
      id: 'net:pwm',
      name: 'PWM',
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
      id: 'connection:pwm',
      netId: 'net:pwm',
      endpoints: [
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
      endpoints: [{ componentId: 'component:q1', pinNumber: '3' }],
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  supportCircuits: [],
  layoutHints: [],
  approvalGates: [],
};

describe('SchematicWriteService', () => {
  it('previews the deterministic KiCad write plan without writing files', async () => {
    const writer = new FakeWriter();
    const preview = await new SchematicWriteService(new FakeDocuments(intent), writer).previewKicad(
      'intent.yaml',
    );
    expect(preview).toMatchObject({
      valid: true,
      productionQuality: {
        threshold: 70,
        passed: true,
      },
      rootSheetId: 'sheet:root',
      drawingSheet: {
        paper: 'A3',
        resolvedTitle: 'Write service release',
        revision: 'A',
        date: '2026-07-16',
        company: 'WhiteChart Studio',
        engineer: 'Codex',
        requiredFieldsPresent: true,
      },
      componentCount: 1,
      netCount: 1,
      connectionCount: 1,
    });
    expect(preview.sheets).toEqual([
      {
        id: 'sheet:power',
        name: 'Power',
        file: 'power.kicad_sch',
        parentId: 'sheet:root',
        componentCount: 1,
        childSheetCount: 0,
      },
      {
        id: 'sheet:root',
        name: 'Root',
        file: 'main.kicad_sch',
        componentCount: 0,
        childSheetCount: 1,
      },
    ]);
    expect(preview.hierarchyPlan.sheetPorts).toEqual([]);
    expect(preview.productionQuality.overallScore).toBeGreaterThanOrEqual(70);
    expect(preview.productionQuality.categories.every((category) => category.score >= 70)).toBe(
      true,
    );
    expect(writer.writes).toBe(0);
    expect(preview.findings).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'SCH_DRAWING_SHEET_METADATA_INCOMPLETE' }),
      ]),
    );
  });

  it('previews deterministic sheet ports for nets crossing a parent-child boundary', async () => {
    const boundaryIntent: SchematicIntent = {
      ...intent,
      components: [
        {
          ...intent.components[0]!,
          pins: [
            ...intent.components[0]!.pins,
            { number: '2', name: 'PWM', requiredNetId: 'net:pwm', noConnect: false },
          ],
        },
        {
          id: 'component:j1',
          reference: 'J1',
          value: 'Root connector',
          sheetId: 'sheet:root',
          symbol: asset('symbol:connector'),
          footprint: asset('footprint:connector'),
          fields: {},
          pins: [
            { number: '1', name: 'VIN', requiredNetId: 'net:vin', noConnect: false },
            { number: '2', name: 'PWM', requiredNetId: 'net:pwm', noConnect: false },
          ],
          requirementIds: [],
          evidenceIds: [],
        },
      ],
      connections: [
        {
          ...intent.connections[0]!,
          endpoints: [
            ...intent.connections[0]!.endpoints,
            { componentId: 'component:j1', pinNumber: '1' },
          ],
        },
        {
          id: 'connection:pwm',
          netId: 'net:pwm',
          endpoints: [
            { componentId: 'component:u1', pinNumber: '2' },
            { componentId: 'component:j1', pinNumber: '2' },
          ],
          requirementIds: [],
          evidenceIds: [],
        },
      ],
      nets: [
        ...intent.nets,
        {
          id: 'net:pwm',
          name: 'PWM',
          domain: 'signal',
          required: true,
          requirementIds: [],
          evidenceIds: [],
        },
      ],
    };
    const preview = await new SchematicWriteService(
      new FakeDocuments(boundaryIntent),
      new FakeWriter(),
    ).previewKicad('intent.yaml');
    expect(preview.hierarchyPlan.sheetPorts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sheetId: 'sheet:power',
          parentSheetId: 'sheet:root',
          netId: 'net:vin',
          name: 'VIN',
          direction: 'input',
          side: 'left',
          xMm: 30,
        }),
        expect.objectContaining({
          sheetId: 'sheet:power',
          parentSheetId: 'sheet:root',
          netId: 'net:pwm',
          name: 'PWM',
          direction: 'bidirectional',
          side: 'right',
          xMm: 70,
        }),
      ]),
    );
  });

  it('warns when release title-block metadata is incomplete but keeps draft preview valid', async () => {
    const draftIntent: SchematicIntent = { ...intent, drawingSheet: undefined };
    const preview = await new SchematicWriteService(
      new FakeDocuments(draftIntent),
      new FakeWriter(),
    ).previewKicad('intent.yaml');
    expect(preview.valid).toBe(true);
    expect(preview.productionQuality.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'quality:title-block',
          score: 70,
          passed: true,
        }),
      ]),
    );
    expect(preview.drawingSheet).toMatchObject({
      paper: 'A4',
      resolvedTitle: 'Write service',
      requiredFieldsPresent: false,
    });
    expect(preview.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'SCH_DRAWING_SHEET_METADATA_INCOMPLETE' }),
      ]),
    );
  });

  it('attaches the preview to write results and refuses invalid structure before writing', async () => {
    const writer = new FakeWriter();
    const result = await new SchematicWriteService(new FakeDocuments(intent), writer).writeKicad(
      'intent.yaml',
      'out',
    );
    expect(result.preview?.valid).toBe(true);
    expect(writer.writes).toBe(1);

    const invalid = {
      ...intent,
      sheets: [
        ...intent.sheets,
        {
          id: 'sheet:duplicate-file',
          name: 'Duplicate',
          file: 'power.kicad_sch',
          parentId: 'sheet:root',
          requirementIds: [],
          evidenceIds: [],
        },
      ],
    };
    const invalidWriter = new FakeWriter();
    await expect(
      new SchematicWriteService(new FakeDocuments(invalid), invalidWriter).writeKicad(
        'intent.yaml',
        'out',
      ),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
    expect(invalidWriter.writes).toBe(0);
  });

  it('enforces populated symbol catalogs before writing KiCad files', async () => {
    const writer = new FakeWriter();
    const missing = await new SchematicWriteService(
      new FakeDocuments(intent),
      writer,
      new FakeStore({
        schemaVersion: '1.0',
        symbols: [symbol('symbol:other')],
        footprints: [],
        referencePatterns: [],
      }),
    ).previewKicad('intent.yaml');

    expect(missing.valid).toBe(false);
    expect(missing.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'SCH_SYMBOL_MISSING', severity: 'error' }),
      ]),
    );
    await expect(
      new SchematicWriteService(
        new FakeDocuments(intent),
        writer,
        new FakeStore({
          schemaVersion: '1.0',
          symbols: [symbol('symbol:other')],
          footprints: [],
          referencePatterns: [],
        }),
      ).writeKicad('intent.yaml', 'out'),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
    expect(writer.writes).toBe(0);

    const empty = await new SchematicWriteService(
      new FakeDocuments(intent),
      new FakeWriter(),
      new FakeStore({ schemaVersion: '1.0', symbols: [], footprints: [], referencePatterns: [] }),
    ).previewKicad('intent.yaml');
    expect(empty.valid).toBe(true);
    expect(empty.findings).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'SCH_SYMBOL_CATALOG_EMPTY' })]),
    );
  });

  it('carries resolved KiCad symbol geometry into the write preview', async () => {
    const preview = await new SchematicWriteService(
      new FakeDocuments(intent),
      new FakeWriter(),
      new FakeStore({
        schemaVersion: '1.0',
        symbols: [symbol('symbol:mcu')],
        footprints: [],
        referencePatterns: [],
      }),
    ).previewKicad('intent.yaml', { production: true });

    expect(preview.valid).toBe(true);
    expect(preview.productionQuality.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'quality:symbol-geometry',
          score: 100,
          passed: true,
        }),
      ]),
    );
    expect(preview.placementPlan.componentPlacements).toEqual([
      expect.objectContaining({
        componentId: 'component:u1',
        symbolId: 'symbol:mcu',
        libraryId: 'Device:mcu',
        geometrySource: 'catalog',
        pinPlacements: [
          expect.objectContaining({
            number: '1',
            name: 'VIN',
            xMm: -2.54,
            yMm: 0,
            angleDeg: 0,
            lengthMm: 2.54,
            source: 'catalog',
          }),
        ],
      }),
    ]);
  });

  it('blocks production previews that rely on generated symbol geometry', async () => {
    const writer = new FakeWriter();
    const service = new SchematicWriteService(new FakeDocuments(intent), writer);

    const preview = await service.previewKicad('intent.yaml', { production: true });

    expect(preview.valid).toBe(false);
    expect(preview.productionQuality.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'quality:symbol-geometry',
          passed: false,
        }),
      ]),
    );
    expect(preview.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'SCH_SYMBOL_GEOMETRY_REQUIRED',
          severity: 'error',
          location: { objectType: 'component', objectId: 'component:u1' },
        }),
      ]),
    );
    await expect(
      service.writeKicad('intent.yaml', 'out', { production: true }),
    ).rejects.toMatchObject({
      code: 'ENGINEERING_VALIDATION_FAILED',
    });
    expect(writer.writes).toBe(0);
  });

  it('blocks resolved symbols that do not expose intent pins', async () => {
    const mismatchedIntent: SchematicIntent = {
      ...intent,
      components: [
        {
          ...intent.components[0]!,
          pins: [{ number: '2', name: 'BOOT', requiredNetId: 'net:vin', noConnect: false }],
        },
      ],
      connections: [
        {
          ...intent.connections[0]!,
          endpoints: [{ componentId: 'component:u1', pinNumber: '2' }],
        },
      ],
    };
    const writer = new FakeWriter();
    const service = new SchematicWriteService(
      new FakeDocuments(mismatchedIntent),
      writer,
      new FakeStore({
        schemaVersion: '1.0',
        symbols: [symbol('symbol:mcu')],
        footprints: [],
        referencePatterns: [],
      }),
    );

    const preview = await service.previewKicad('intent.yaml');

    expect(preview.valid).toBe(false);
    expect(preview.productionQuality).toMatchObject({
      threshold: 70,
      passed: false,
    });
    expect(preview.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'SCH_SYMBOL_PIN_MISMATCH',
          severity: 'error',
          location: { objectType: 'component', objectId: 'component:u1' },
        }),
      ]),
    );
    await expect(service.writeKicad('intent.yaml', 'out')).rejects.toMatchObject({
      code: 'ENGINEERING_VALIDATION_FAILED',
    });
    expect(writer.writes).toBe(0);
  });

  it('includes deterministic placement and orthogonal wiring plans in previews', async () => {
    const preview = await new SchematicWriteService(
      new FakeDocuments(layoutIntent),
      new FakeWriter(),
    ).previewKicad('layout-intent.yaml');
    expect(preview.valid).toBe(true);
    expect(preview.productionQuality.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'quality:routing',
          passed: true,
        }),
        expect.objectContaining({
          id: 'quality:placement',
          passed: true,
        }),
      ]),
    );
    expect(
      preview.findings.filter((finding) => finding.code === 'SCH_PLACE_COMPONENT_OVERLAP'),
    ).toEqual([]);
    expect(preview.placementPlan.gridMm).toBe(2.54);
    expect(preview.placementPlan.componentPlacements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          componentId: 'component:j1',
          reference: 'J1',
          region: 'left-edge',
        }),
        expect.objectContaining({
          componentId: 'component:u1',
          reference: 'U1',
          region: 'center-control',
        }),
        expect.objectContaining({
          componentId: 'component:q1',
          reference: 'Q1',
          region: 'right-output',
        }),
      ]),
    );
    expect(preview.wiringPlan.netRoutes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          netId: 'net:vin',
          style: 'power-symbol',
          segmentCount: 2,
        }),
        expect.objectContaining({
          netId: 'net:gnd',
          style: 'ground-symbol',
        }),
        expect.objectContaining({
          netId: 'net:pwm',
          style: 'orthogonal-wire',
          segmentCount: 2,
        }),
        expect.objectContaining({
          netId: 'net:enable',
          style: 'global-label',
          label: 'EN',
        }),
      ]),
    );
    expect(preview.wiringPlan.noConnects).toEqual([
      {
        componentId: 'component:u1',
        pinNumber: '5',
        reason: 'Pin is intentionally marked no-connect in schematic intent.',
      },
    ]);
    expect(preview.findings).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'SCH_PLACE_COMPONENT_OVERLAP' })]),
    );
  });

  it('applies layout hints to professional placement previews', async () => {
    const hintedIntent: SchematicIntent = {
      ...layoutIntent,
      layoutHints: [
        {
          id: 'layout:power-flow',
          kind: 'left-to-right-flow',
          objectIds: ['component:j1', 'component:u1', 'component:q1'],
          xMm: 25,
          yMm: 40,
        },
        {
          id: 'layout:testpoint-region',
          kind: 'sheet-region',
          objectIds: ['component:tp1'],
          xMm: 150,
          yMm: 55,
        },
      ],
    };

    const preview = await new SchematicWriteService(
      new FakeDocuments(hintedIntent),
      new FakeWriter(),
    ).previewKicad('layout-intent.yaml');

    expect(preview.valid).toBe(true);
    const placements = preview.placementPlan.componentPlacements;
    expect(placements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          componentId: 'component:j1',
          xMm: 25,
          yMm: 40,
        }),
        expect.objectContaining({
          componentId: 'component:u1',
          xMm: 63,
          yMm: 40,
        }),
        expect.objectContaining({
          componentId: 'component:q1',
          xMm: 101,
          yMm: 40,
        }),
        expect.objectContaining({
          componentId: 'component:tp1',
          xMm: 150,
          yMm: 55,
        }),
      ]),
    );
    for (const componentId of ['component:j1', 'component:u1', 'component:q1'])
      expect(
        placements.find((placement) => placement.componentId === componentId)?.reason,
      ).toContain('layout:power-flow');
    expect(
      placements.find((placement) => placement.componentId === 'component:tp1')?.reason,
    ).toContain('layout:testpoint-region');
  });

  it('blocks placement previews that push components outside the drawing frame', async () => {
    const outOfFrameIntent: SchematicIntent = {
      ...layoutIntent,
      drawingSheet: {
        paper: 'A4',
        title: 'Out of frame test',
        revision: 'A',
        date: '2026-07-23',
        engineer: 'Codex',
        fields: {},
      },
      layoutHints: [
        {
          id: 'layout:bad-coordinate',
          kind: 'sheet-region',
          objectIds: ['component:q1'],
          xMm: 290,
          yMm: 190,
        },
      ],
    };

    const writer = new FakeWriter();
    const service = new SchematicWriteService(new FakeDocuments(outOfFrameIntent), writer);
    const preview = await service.previewKicad('layout-intent.yaml');

    expect(preview.valid).toBe(false);
    expect(preview.productionQuality.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'quality:placement',
          passed: false,
        }),
      ]),
    );
    expect(
      preview.productionQuality.categories.find((category) => category.id === 'quality:placement')
        ?.score,
    ).toBeLessThan(70);
    expect(preview.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'SCH_PLACE_COMPONENT_OUT_OF_FRAME',
          severity: 'error',
          location: { objectType: 'component', objectId: 'component:q1' },
        }),
      ]),
    );
    await expect(service.writeKicad('layout-intent.yaml', 'out')).rejects.toMatchObject({
      code: 'ENGINEERING_VALIDATION_FAILED',
    });
    expect(writer.writes).toBe(0);
  });
});

function asset(assetId: string) {
  return { assetId, revision: '1', fingerprint, validationManifestId: `manifest:${assetId}` };
}

class FakeDocuments implements StructuredDocumentPort {
  constructor(private readonly value: unknown) {}
  load(): Promise<unknown> {
    return Promise.resolve(this.value);
  }
}

class FakeWriter implements SchematicWriterPort {
  writes = 0;
  write(intentValue: SchematicIntent, outputDirectory: string): Promise<SchematicWriteResult> {
    this.writes += 1;
    return Promise.resolve({
      schemaVersion: '1.0',
      intentId: intentValue.id,
      rootPath: `${outputDirectory}/main.kicad_sch`,
      writtenFiles: [`${outputDirectory}/main.kicad_sch`],
      deterministic: true,
    });
  }
}

class FakeStore implements SchematicKnowledgeStorePort {
  constructor(private readonly value: SchematicKnowledgeCatalog) {}
  upsertSymbols(records: SymbolCatalogRecord[]): Promise<SymbolCatalogRecord[]> {
    return Promise.resolve(records);
  }
  upsertFootprints(records: FootprintCatalogRecord[]): Promise<FootprintCatalogRecord[]> {
    return Promise.resolve(records);
  }
  upsertReferencePatterns(
    records: LearnedReferenceSchematicPattern[],
  ): Promise<LearnedReferenceSchematicPattern[]> {
    return Promise.resolve(records);
  }
  catalog(): Promise<SchematicKnowledgeCatalog> {
    return Promise.resolve(this.value);
  }
}

function symbol(id: string): SymbolCatalogRecord {
  return {
    schemaVersion: '1.0',
    id,
    libraryId: `Device:${id.replace(/^symbol:/, '')}`,
    name: id.replace(/^symbol:/, '').toUpperCase(),
    sourcePath: 'libraries/Device.kicad_sym',
    sourceHash: fingerprint,
    aliases: [],
    properties: {},
    pins: [
      {
        number: '1',
        name: 'VIN',
        electricalType: 'power_in',
        unit: 1,
        hidden: false,
        geometry: {
          position: { xMm: 0, yMm: 0 },
          angleDeg: 0,
          lengthMm: 2.54,
          connectionPoint: { xMm: -2.54, yMm: 0 },
          graphicEnd: { xMm: 0, yMm: 0 },
        },
        source: { path: 'libraries/Device.kicad_sym', line: 1 },
      },
    ],
  };
}
