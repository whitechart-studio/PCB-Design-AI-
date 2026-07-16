import {
  catalogQueryResultSchema,
  componentIntelligenceReportSchema,
  type CatalogQueryResult,
  type ComponentIntelligenceReport,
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
    return this.findSymbol(symbolId);
  }

  async inspectIntelligence(symbolId: string): Promise<ComponentIntelligenceReport> {
    const symbol = await this.findSymbol(symbolId);
    const findings = [];
    const maturity = symbol.maturity ?? 'symbol-only';
    const supportCircuits = symbol.supportCircuits ?? [];
    const layoutCautions = symbol.layoutCautions ?? [];
    if (maturity === 'symbol-only')
      findings.push({
        code: 'COMPONENT_INTELLIGENCE_SYMBOL_ONLY',
        severity: 'warning' as const,
        message: 'Component knowledge contains symbol pins but no governed role/support data.',
        remediation:
          'Install or ingest a reviewed bundle with pin roles and support-circuit claims.',
      });
    const pinsWithoutGeometry = symbol.pins.filter((pin) => !pin.geometry);
    if (pinsWithoutGeometry.length > 0)
      findings.push({
        code: 'COMPONENT_INTELLIGENCE_PIN_GEOMETRY_MISSING',
        severity: 'warning' as const,
        message: `Symbol ${symbol.libraryId} has ${pinsWithoutGeometry.length} pin(s) without KiCad geometry.`,
        remediation:
          'Ingest a KiCad symbol library with pin (at ...) and length data before professional schematic writing.',
      });
    for (const requirement of supportCircuits) {
      const missingRoles = requirement.requiredPinRoles.filter(
        (role) => !symbol.pins.some((pin) => pin.role === role),
      );
      if (missingRoles.length > 0)
        findings.push({
          code: 'COMPONENT_INTELLIGENCE_MISSING_PIN_ROLE',
          severity: 'error' as const,
          message: `Support circuit ${requirement.kind} references missing pin roles: ${missingRoles.join(', ')}.`,
          remediation: 'Correct the component intelligence bundle before generating schematics.',
        });
    }
    return componentIntelligenceReportSchema.parse({
      schemaVersion: '1.0',
      symbolId: symbol.id,
      libraryId: symbol.libraryId,
      maturity,
      sourceIds: symbol.sourceIds ?? [],
      pins: symbol.pins.map((pin) => ({
        number: pin.number,
        name: pin.name,
        role: pin.role,
        aliases: pin.aliases ?? [],
        electricalType: pin.electricalType,
        geometry: pin.geometry,
      })),
      supportCircuits,
      layoutCautions,
      findings,
    });
  }

  private async findSymbol(symbolId: string): Promise<SymbolCatalogRecord> {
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
      ...(pin.role ? [[`pin.${pin.number}.role`, pin.role] as const] : []),
      ...(pin.aliases ?? []).map((alias) => [`pin.${pin.number}.alias`, alias] as const),
    ]),
  ];
  return [
    ...new Set(
      candidates.filter(([, value]) => value.toLowerCase().includes(query)).map(([field]) => field),
    ),
  ].sort();
}
