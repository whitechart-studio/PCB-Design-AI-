import {
  catalogQueryResultSchema,
  type CatalogQueryResult,
  type FootprintCatalogRecord,
  type SymbolCatalogRecord,
} from '@pcb/contracts';
import type { LibraryCatalogReaderPort } from '../ports/library-catalog-reader-port.js';
import type { SchematicKnowledgeStorePort } from '../ports/schematic-knowledge-store-port.js';
import { PcbError } from '../../domain/errors.js';

export class SchematicKnowledgeService {
  constructor(
    private readonly reader: LibraryCatalogReaderPort,
    private readonly store: SchematicKnowledgeStorePort,
  ) {}

  async ingestSymbols(
    paths: string[],
  ): Promise<{ schemaVersion: '1.0'; symbols: SymbolCatalogRecord[] }> {
    const records = (await Promise.all(paths.map((path) => this.reader.readSymbols(path)))).flat();
    return { schemaVersion: '1.0', symbols: await this.store.upsertSymbols(records) };
  }

  async ingestFootprints(
    paths: string[],
  ): Promise<{ schemaVersion: '1.0'; footprints: FootprintCatalogRecord[] }> {
    const records = (
      await Promise.all(paths.map((path) => this.reader.readFootprints(path)))
    ).flat();
    return { schemaVersion: '1.0', footprints: await this.store.upsertFootprints(records) };
  }

  catalog() {
    return this.store.catalog();
  }

  async searchSymbol(query: string): Promise<CatalogQueryResult> {
    const normalized = query.trim().toLowerCase();
    if (!normalized) throw new PcbError('INVALID_REQUEST', 'Symbol search query cannot be empty.');
    const catalog = await this.store.catalog();
    const symbols = catalog.symbols
      .map((symbol) => ({ symbol, matchedFields: matchedFields(symbol, normalized) }))
      .filter(({ matchedFields: fields }) => fields.length > 0)
      .sort((left, right) => {
        const scoreDelta = right.matchedFields.length - left.matchedFields.length;
        if (scoreDelta !== 0) return scoreDelta;
        return left.symbol.libraryId.localeCompare(right.symbol.libraryId);
      })
      .map(({ symbol, matchedFields: fields }) => ({
        id: symbol.id,
        libraryId: symbol.libraryId,
        name: symbol.name,
        sourcePath: symbol.sourcePath,
        pinCount: symbol.pins.length,
        matchedFields: fields,
      }));
    return catalogQueryResultSchema.parse({ schemaVersion: '1.0', query, symbols });
  }

  async inspectSymbol(symbolId: string): Promise<SymbolCatalogRecord> {
    const catalog = await this.store.catalog();
    const symbol = catalog.symbols.find(
      (candidate) => candidate.id === symbolId || candidate.libraryId === symbolId,
    );
    if (!symbol)
      throw new PcbError(
        'INVALID_REQUEST',
        `Unknown symbol ${symbolId}.`,
        'Ingest the KiCad symbol library first or use a known symbol ID.',
      );
    return symbol;
  }
}

function matchedFields(symbol: SymbolCatalogRecord, query: string): string[] {
  const candidates: ReadonlyArray<readonly [string, string]> = [
    ['id', symbol.id],
    ['libraryId', symbol.libraryId],
    ['name', symbol.name],
    ...symbol.aliases.map((alias) => ['alias', alias] as const),
    ...Object.entries(symbol.properties).map(([key, value]) => [`property.${key}`, value] as const),
    ...symbol.pins.flatMap((pin) => [
      [`pin.${pin.number}.name`, pin.name] as const,
      [`pin.${pin.number}.number`, pin.number] as const,
      [`pin.${pin.number}.type`, pin.electricalType] as const,
    ]),
  ];
  return [
    ...new Set(
      candidates.filter(([, value]) => value.toLowerCase().includes(query)).map(([field]) => field),
    ),
  ].sort();
}
