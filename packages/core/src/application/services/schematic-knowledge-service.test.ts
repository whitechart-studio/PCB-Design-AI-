import { describe, expect, it } from 'vitest';
import type {
  FootprintCatalogRecord,
  SchematicKnowledgeCatalog,
  SymbolCatalogRecord,
} from '@pcb/contracts';
import type { LibraryCatalogReaderPort } from '../ports/library-catalog-reader-port.js';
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
  catalogValue: SchematicKnowledgeCatalog = { schemaVersion: '1.0', symbols: [], footprints: [] };
  upsertSymbols(records: SymbolCatalogRecord[]) {
    this.catalogValue = { ...this.catalogValue, symbols: records };
    return Promise.resolve(records);
  }
  upsertFootprints(records: FootprintCatalogRecord[]) {
    this.catalogValue = { ...this.catalogValue, footprints: records };
    return Promise.resolve(records);
  }
  catalog() {
    return Promise.resolve(this.catalogValue);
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
});
