import { describe, expect, it } from 'vitest';
import type {
  FootprintCatalogRecord,
  LearnedReferenceSchematicPattern,
  SchematicKnowledgeCatalog,
  SchematicReadModel,
  SymbolCatalogRecord,
} from '@pcb/contracts';
import type { LibraryCatalogReaderPort } from '../ports/library-catalog-reader-port.js';
import type { SchematicReaderPort } from '../ports/schematic-reader-port.js';
import type { SchematicKnowledgeStorePort } from '../ports/schematic-knowledge-store-port.js';
import { SchematicKnowledgeService } from './schematic-knowledge-service.js';

const symbol: SymbolCatalogRecord = {
  schemaVersion: '1.0',
  id: 'symbol:MCU',
  libraryId: 'Device:MCU',
  name: 'MCU',
  sourcePath: 'mcu.kicad_sym',
  sourceHash: `sha256:${'a'.repeat(64)}`,
  aliases: ['esp32'],
  properties: { Datasheet: 'https://example.com/mcu.pdf' },
  sourceIds: ['source:mcu-datasheet'],
  maturity: 'support-circuits',
  pins: [
    {
      number: '1',
      name: 'EN',
      electricalType: 'input',
      role: 'enable',
      aliases: ['enable'],
      unit: 1,
      hidden: false,
      geometry: {
        position: { xMm: -5.08, yMm: 0 },
        angleDeg: 0,
        lengthMm: 2.54,
        connectionPoint: { xMm: -5.08, yMm: 0 },
        graphicEnd: { xMm: -2.54, yMm: 0 },
      },
      source: { path: 'mcu.kicad_sym', line: 4 },
    },
  ],
  supportCircuits: [
    {
      id: 'claim:mcu-enable-pullup',
      kind: 'pull-up',
      sourceIds: ['source:mcu-datasheet'],
      rationale: 'Enable pins require a defined logic state.',
      requiredPinRoles: ['enable'],
      optionalPinRoles: [],
      generatedComponentKinds: ['resistor'],
    },
  ],
  layoutCautions: [
    {
      id: 'claim:mcu-enable-short-trace',
      sourceIds: ['source:mcu-datasheet'],
      rationale: 'Avoid noisy enable routing.',
      severity: 'warning',
      objectRole: 'enable',
      message: 'Route enable away from switching nodes.',
    },
  ],
};

class FakeReader implements LibraryCatalogReaderPort {
  readSymbols = () => Promise.resolve([symbol]);
  readFootprints = () => Promise.resolve([] as FootprintCatalogRecord[]);
}

class FakeStore implements SchematicKnowledgeStorePort {
  catalogValue: SchematicKnowledgeCatalog = {
    schemaVersion: '1.0',
    symbols: [],
    footprints: [],
    referencePatterns: [],
  };
  upsertSymbols(records: SymbolCatalogRecord[]) {
    this.catalogValue = { ...this.catalogValue, symbols: records };
    return Promise.resolve(records);
  }
  upsertFootprints(records: FootprintCatalogRecord[]) {
    this.catalogValue = { ...this.catalogValue, footprints: records };
    return Promise.resolve(records);
  }
  upsertReferencePatterns(records: LearnedReferenceSchematicPattern[]) {
    this.catalogValue = { ...this.catalogValue, referencePatterns: records };
    return Promise.resolve(records);
  }
  catalog() {
    return Promise.resolve(this.catalogValue);
  }
}

class FakeSchematicReader implements SchematicReaderPort {
  read(): Promise<SchematicReadModel> {
    return Promise.resolve({
      schemaVersion: '1.0',
      sourcePath: 'refs/ti-half-bridge.kicad_sch',
      sourceHash: `sha256:${'e'.repeat(64)}`,
      kicadVersion: '20250114',
      sheets: [
        {
          id: 'sheet:root',
          name: 'Root',
          file: 'refs/ti-half-bridge.kicad_sch',
          source: { path: 'refs/ti-half-bridge.kicad_sch', uuid: 'root' },
        },
        {
          id: 'sheet:power',
          name: 'Power',
          file: 'power.kicad_sch',
          parentId: 'sheet:root',
          source: { path: 'refs/ti-half-bridge.kicad_sch', uuid: 'power' },
        },
      ],
      symbols: [
        {
          id: 'symbol:u1',
          reference: 'U1',
          value: 'LMG1210',
          libraryId: 'Driver:LMG1210',
          position: { x: 100, y: 50, unit: 'mm' },
          pins: [
            {
              number: '1',
              name: 'VIN',
              electricalType: 'power_in',
              position: { x: 95, y: 50, unit: 'mm' },
            },
            {
              number: '2',
              name: 'PWM',
              electricalType: 'input',
              position: { x: 95, y: 55, unit: 'mm' },
            },
          ],
          source: { path: 'refs/ti-half-bridge.kicad_sch', uuid: 'u1' },
        },
        {
          id: 'symbol:q1',
          reference: 'Q1',
          value: 'EPC2020',
          libraryId: 'Transistor:FET',
          position: { x: 160, y: 50, unit: 'mm' },
          pins: [
            {
              number: '1',
              name: 'G',
              electricalType: 'input',
              position: { x: 155, y: 50, unit: 'mm' },
            },
          ],
          source: { path: 'refs/ti-half-bridge.kicad_sch', uuid: 'q1' },
        },
      ],
      wires: [
        {
          id: 'wire:vin',
          points: [
            { x: 95, y: 50, unit: 'mm' },
            { x: 90, y: 50, unit: 'mm' },
          ],
          source: { path: 'refs/ti-half-bridge.kicad_sch', uuid: 'wire-vin' },
        },
        {
          id: 'wire:pwm',
          points: [
            { x: 95, y: 55, unit: 'mm' },
            { x: 90, y: 55, unit: 'mm' },
          ],
          source: { path: 'refs/ti-half-bridge.kicad_sch', uuid: 'wire-pwm' },
        },
      ],
      labels: [
        {
          id: 'label:vin',
          name: 'VIN',
          kind: 'global',
          position: { x: 90, y: 50, unit: 'mm' },
          source: { path: 'refs/ti-half-bridge.kicad_sch', uuid: 'label-vin' },
        },
        {
          id: 'label:pwm',
          name: 'PWM',
          kind: 'hierarchical',
          position: { x: 90, y: 55, unit: 'mm' },
          source: { path: 'refs/ti-half-bridge.kicad_sch', uuid: 'label-pwm' },
        },
        {
          id: 'label:pwm-child',
          name: 'PWM',
          kind: 'hierarchical',
          position: { x: 10, y: 10, unit: 'mm' },
          source: { path: 'power.kicad_sch', uuid: 'label-pwm-child' },
        },
      ],
      junctions: [],
      diagnostics: [],
    });
  }
}

describe('SchematicKnowledgeService', () => {
  it('ingests symbols and searches aliases and pins deterministically', async () => {
    const store = new FakeStore();
    const service = new SchematicKnowledgeService(new FakeReader(), store);
    await service.ingestSymbols(['mcu.kicad_sym']);
    expect((await service.searchSymbol('esp32')).symbols[0]).toMatchObject({
      id: 'symbol:MCU',
      matchedFields: ['alias'],
    });
    expect((await service.searchSymbol('EN')).symbols[0]?.matchedFields).toEqual([
      'pin.1.alias',
      'pin.1.name',
      'pin.1.role',
    ]);
  });

  it('inspects symbols by catalog ID or library ID', async () => {
    const store = new FakeStore();
    const service = new SchematicKnowledgeService(new FakeReader(), store);
    await service.ingestSymbols(['mcu.kicad_sym']);
    await expect(service.inspectSymbol('Device:MCU')).resolves.toMatchObject({ id: 'symbol:MCU' });
  });

  it('reports queryable component intelligence with pin roles and support circuits', async () => {
    const store = new FakeStore();
    const service = new SchematicKnowledgeService(new FakeReader(), store);
    await service.ingestSymbols(['mcu.kicad_sym']);
    await expect(service.inspectIntelligence('Device:MCU')).resolves.toMatchObject({
      symbolId: 'symbol:MCU',
      maturity: 'support-circuits',
      pins: [
        {
          role: 'enable',
          aliases: ['enable'],
          geometry: {
            position: { xMm: -5.08, yMm: 0 },
            angleDeg: 0,
            lengthMm: 2.54,
            connectionPoint: { xMm: -5.08, yMm: 0 },
            graphicEnd: { xMm: -2.54, yMm: 0 },
          },
        },
      ],
      supportCircuits: [{ kind: 'pull-up', requiredPinRoles: ['enable'] }],
      layoutCautions: [{ objectRole: 'enable' }],
      findings: [],
    });
  });

  it('flags support-circuit requirements that reference missing pin roles', async () => {
    const store = new FakeStore();
    store.catalogValue = {
      schemaVersion: '1.0',
      footprints: [],
      referencePatterns: [],
      symbols: [
        {
          ...symbol,
          pins: [{ ...symbol.pins[0]!, role: undefined }],
        },
      ],
    };
    const service = new SchematicKnowledgeService(new FakeReader(), store);
    await expect(service.inspectIntelligence('Device:MCU')).resolves.toMatchObject({
      findings: [{ code: 'COMPONENT_INTELLIGENCE_MISSING_PIN_ROLE' }],
    });
  });

  it('flags symbols that lack usable pin geometry', async () => {
    const store = new FakeStore();
    store.catalogValue = {
      schemaVersion: '1.0',
      footprints: [],
      referencePatterns: [],
      symbols: [
        {
          ...symbol,
          pins: [{ ...symbol.pins[0]!, geometry: undefined }],
        },
      ],
    };
    const service = new SchematicKnowledgeService(new FakeReader(), store);
    await expect(service.inspectIntelligence('Device:MCU')).resolves.toMatchObject({
      findings: [{ code: 'COMPONENT_INTELLIGENCE_PIN_GEOMETRY_MISSING' }],
    });
  });

  it('learns and searches reusable reference schematic patterns', async () => {
    const store = new FakeStore();
    const service = new SchematicKnowledgeService(
      new FakeReader(),
      store,
      new FakeSchematicReader(),
    );
    const learned = await service.learnReferencePattern('refs/ti-half-bridge.kicad_sch');
    expect(learned).toMatchObject({
      id: `pattern:reference:ti-half-bridge.kicad_sch:${'e'.repeat(12)}`,
      sourcePath: 'refs/ti-half-bridge.kicad_sch',
      counts: { sheets: 2, symbols: 2, nets: 2 },
      hierarchy: { pageCount: 2, maxDepth: 1, crossSheetNetCount: 1 },
      componentFamilies: [
        { libraryId: 'Driver:LMG1210', value: 'LMG1210', references: ['U1'], count: 1 },
        { libraryId: 'Transistor:FET', value: 'EPC2020', references: ['Q1'], count: 1 },
      ],
      netDomains: [
        { name: 'PWM', domain: 'interface', endpointCount: 1 },
        { name: 'VIN', domain: 'power', endpointCount: 1 },
      ],
    });
    await expect(service.inspectReferencePattern(learned.id)).resolves.toMatchObject({
      id: learned.id,
    });
    await expect(service.searchReferencePatterns('lmg1210')).resolves.toMatchObject({
      patterns: [{ id: learned.id }],
    });
  });
});
