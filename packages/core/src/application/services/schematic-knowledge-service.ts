import { basename } from 'node:path';
import { createHash } from 'node:crypto';
import {
  catalogQueryResultSchema,
  componentIntelligenceReportSchema,
  learnedReferencePatternQueryResultSchema,
  learnedReferenceSchematicPatternSchema,
  type CatalogQueryResult,
  type ComponentIntelligenceReport,
  type FootprintCatalogRecord,
  type LearnedReferencePatternQueryResult,
  type LearnedReferenceSchematicPattern,
  type SymbolCatalogRecord,
} from '@pcb/contracts';
import type { LibraryCatalogReaderPort } from '../ports/library-catalog-reader-port.js';
import type { SchematicReaderPort } from '../ports/schematic-reader-port.js';
import type { SchematicKnowledgeStorePort } from '../ports/schematic-knowledge-store-port.js';
import { PcbError } from '../../domain/errors.js';
import { SchematicService } from './schematic-service.js';

export class SchematicKnowledgeService {
  constructor(
    private readonly reader: LibraryCatalogReaderPort,
    private readonly store: SchematicKnowledgeStorePort,
    private readonly schematicReader?: SchematicReaderPort,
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

  async learnReferencePattern(path: string): Promise<LearnedReferenceSchematicPattern> {
    if (!this.schematicReader)
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        'Reference schematic learning requires a configured schematic reader.',
        'Use the CLI or MCP composition that includes the KiCad schematic reader.',
      );
    const schematic = new SchematicService(this.schematicReader);
    const [model, netlist, hierarchy] = await Promise.all([
      schematic.inspect(path),
      schematic.netlist(path),
      schematic.hierarchy(path),
    ]);
    const pattern = learnedReferenceSchematicPatternSchema.parse({
      schemaVersion: '1.0',
      id: `pattern:reference:${slug(basename(path))}:${model.sourceHash.slice('sha256:'.length, 'sha256:'.length + 12)}`,
      sourcePath: model.sourcePath,
      sourceHash: model.sourceHash,
      title: basename(path).replace(/\.kicad_sch$/i, ''),
      counts: {
        sheets: model.sheets.length,
        symbols: model.symbols.length,
        wires: model.wires.length,
        labels: model.labels.length,
        junctions: model.junctions.length,
        nets: netlist.nets.length,
        unconnectedPins: netlist.unconnectedPins.length,
      },
      hierarchy: {
        pageCount: hierarchy.pageCount,
        maxDepth: Math.max(0, ...hierarchy.sheets.map((sheet) => sheet.depth)),
        crossSheetNetCount: hierarchy.crossSheetNets.length,
        unresolvedLabelCount: hierarchy.unresolvedCrossSheetLabels.length,
      },
      componentFamilies: componentFamilies(model.symbols),
      netDomains: netlist.nets
        .map((net) => ({
          name: net.name,
          domain: inferDomain(net.name, net.aliases),
          aliases: net.aliases,
          endpointCount: net.endpoints.length,
        }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      findings: [
        ...model.diagnostics
          .filter((diagnostic) => diagnostic.severity !== 'info')
          .map((diagnostic) => ({
            code: diagnostic.code,
            severity: diagnostic.severity,
            message: diagnostic.message,
            remediation: 'Repair the reference schematic before promoting this learned pattern.',
          })),
        ...hierarchy.findings.map((finding) => ({
          code: finding.code,
          severity: finding.severity,
          message: finding.message,
          remediation: finding.remediation,
        })),
      ].sort((left, right) =>
        `${left.severity}:${left.code}:${left.message}`.localeCompare(
          `${right.severity}:${right.code}:${right.message}`,
        ),
      ),
    });
    return (await this.store.upsertReferencePatterns([pattern]))[0]!;
  }

  async inspectReferencePattern(id: string): Promise<LearnedReferenceSchematicPattern> {
    const catalog = await this.store.catalog();
    const pattern = catalog.referencePatterns.find((candidate) => candidate.id === id);
    if (!pattern)
      throw new PcbError(
        'INVALID_REQUEST',
        `Unknown reference schematic pattern ${id}.`,
        'Run pcb kb learn-reference-schematic first or search learned reference patterns.',
      );
    return pattern;
  }

  async searchReferencePatterns(query: string): Promise<LearnedReferencePatternQueryResult> {
    const normalized = query.trim().toLowerCase();
    if (!normalized)
      throw new PcbError('INVALID_REQUEST', 'Reference pattern search query cannot be empty.');
    const catalog = await this.store.catalog();
    const patterns = catalog.referencePatterns
      .filter((pattern) => referencePatternText(pattern).includes(normalized))
      .sort((left, right) => left.id.localeCompare(right.id));
    return learnedReferencePatternQueryResultSchema.parse({
      schemaVersion: '1.0',
      query,
      patterns,
    });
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

function componentFamilies(
  symbols: Array<{ libraryId: string; value: string; reference: string }>,
): LearnedReferenceSchematicPattern['componentFamilies'] {
  const groups = new Map<
    string,
    { libraryId: string; value: string; references: string[]; count: number }
  >();
  for (const symbol of symbols) {
    const key = `${symbol.libraryId}|${symbol.value}`;
    const group = groups.get(key) ?? {
      libraryId: symbol.libraryId,
      value: symbol.value,
      references: [],
      count: 0,
    };
    group.references.push(symbol.reference);
    group.count += 1;
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, references: group.references.sort() }))
    .sort(
      (left, right) =>
        right.count - left.count ||
        left.libraryId.localeCompare(right.libraryId) ||
        left.value.localeCompare(right.value),
    );
}

function inferDomain(
  name: string,
  aliases: string[],
): LearnedReferenceSchematicPattern['netDomains'][number]['domain'] {
  const value = [name, ...aliases].join(' ').toUpperCase();
  if (/^(GND|PGND|AGND|DGND|VSS)\b/.test(value)) return 'ground';
  if (/^(\+?\d+V|VCC|VDD|VIN|VBUS|VSYS|PWR|PVDD)\b/.test(value)) return 'power';
  if (/\b(CLK|XTAL|OSC)\b/.test(value)) return 'clock';
  if (/\b(RST|RESET|EN|ENABLE|BOOT)\b/.test(value)) return 'reset';
  if (/\b(USB|I2C|SPI|UART|CAN|ETH|JTAG|SWD|PWM)\b/.test(value)) return 'interface';
  if (/\b(FB|SENSE|ADC|DAC|COMP|REF)\b/.test(value)) return 'analog';
  return 'signal';
}

function referencePatternText(pattern: LearnedReferenceSchematicPattern): string {
  return [
    pattern.id,
    pattern.sourcePath,
    pattern.title,
    ...pattern.componentFamilies.flatMap((family) => [
      family.libraryId,
      family.value,
      ...family.references,
    ]),
    ...pattern.netDomains.flatMap((net) => [net.name, net.domain, ...net.aliases]),
  ]
    .join(' ')
    .toLowerCase();
}

function slug(value: string): string {
  const normalized = value
    .toLowerCase()
    .replace(/[^a-z0-9._:-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || createHash('sha256').update(value).digest('hex').slice(0, 12);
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
