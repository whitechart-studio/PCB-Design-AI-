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
  pins: [
    {
      number: '1',
      name: 'EN',
      electricalType: 'input',
      unit: 1,
      hidden: false,
      source: { path: 'mcu.kicad_sym', line: 4 },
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
    expect((await service.searchSymbol('EN')).symbols[0]?.matchedFields).toEqual(['pin.1.name']);
  });

  it('inspects symbols by catalog ID or library ID', async () => {
    const store = new FakeStore();
    const service = new SchematicKnowledgeService(new FakeReader(), store);
    await service.ingestSymbols(['mcu.kicad_sym']);
    await expect(service.inspectSymbol('Device:MCU')).resolves.toMatchObject({ id: 'symbol:MCU' });
  });
});
