import {
  schematicSymbolResolutionReportSchema,
  type SchematicIntent,
  type SchematicIntentFinding,
  type SchematicKnowledgeCatalog,
  type SchematicSymbolResolutionFinding,
  type SchematicSymbolResolutionReport,
  type SymbolCatalogRecord,
} from '@pcb/contracts';
import type { SchematicKnowledgeStorePort } from '../ports/schematic-knowledge-store-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { parseSchematicIntent } from './schematic-intent-service.js';

export class SchematicSymbolResolutionService {
  constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly store: SchematicKnowledgeStorePort,
  ) {}

  async resolveIntent(path: string): Promise<SchematicSymbolResolutionReport> {
    const intent = parseSchematicIntent(await this.documents.load(path));
    return resolveIntentSymbols(intent, await this.store.catalog());
  }
}

export function resolveIntentSymbols(
  intent: SchematicIntent,
  catalog: SchematicKnowledgeCatalog,
): SchematicSymbolResolutionReport {
  const findings: SchematicSymbolResolutionFinding[] = [];
  if (catalog.symbols.length === 0)
    findings.push({
      code: 'SCH_SYMBOL_CATALOG_EMPTY',
      severity: 'warning',
      message: 'Schematic symbol knowledge catalog is empty; symbol resolution was not enforced.',
      remediation: 'Run pcb kb ingest-symbols with the project KiCad symbol libraries.',
    });

  const components = intent.components
    .map((component) => {
      const requested = component.symbol.assetId?.trim();
      if (!requested)
        return {
          componentId: component.id,
          reference: component.reference,
          status: 'unresolved' as const,
          candidateSymbolIds: [],
        };
      if (catalog.symbols.length === 0)
        return {
          componentId: component.id,
          reference: component.reference,
          requestedSymbolAssetId: requested,
          status: 'catalog-empty' as const,
          candidateSymbolIds: [],
        };
      const candidates = resolveCandidates(requested, catalog.symbols);
      if (candidates.length === 0) {
        findings.push({
          code: 'SCH_SYMBOL_MISSING',
          severity: 'error',
          componentId: component.id,
          symbolAssetId: requested,
          message: `${component.reference} references symbol ${requested}, but it is not in the KiCad symbol catalog.`,
          remediation:
            'Ingest the matching KiCad .kicad_sym library or update the component symbol asset ID.',
        });
        return {
          componentId: component.id,
          reference: component.reference,
          requestedSymbolAssetId: requested,
          status: 'missing' as const,
          candidateSymbolIds: [],
        };
      }
      if (candidates.length > 1) {
        findings.push({
          code: 'SCH_SYMBOL_AMBIGUOUS',
          severity: 'error',
          componentId: component.id,
          symbolAssetId: requested,
          message: `${component.reference} symbol ${requested} matched multiple catalog symbols.`,
          remediation:
            'Use an exact catalog symbol ID or KiCad library ID to disambiguate the component.',
        });
        return {
          componentId: component.id,
          reference: component.reference,
          requestedSymbolAssetId: requested,
          status: 'ambiguous' as const,
          candidateSymbolIds: candidates.map((candidate) => candidate.id).sort(),
        };
      }
      const symbol = candidates[0]!;
      const geometryPinCount = symbol.pins.filter((pin) => pin.geometry).length;
      const geometryComplete = geometryPinCount === symbol.pins.length && symbol.pins.length > 0;
      if (!geometryComplete)
        findings.push({
          code: 'SCH_SYMBOL_GEOMETRY_INCOMPLETE',
          severity: 'warning',
          componentId: component.id,
          symbolAssetId: requested,
          message: `${component.reference} resolved to ${symbol.libraryId}, but not every pin has KiCad geometry.`,
          remediation:
            'Use a KiCad symbol with pin (at ...) and length data before professional schematic routing.',
        });
      return {
        componentId: component.id,
        reference: component.reference,
        requestedSymbolAssetId: requested,
        status: geometryComplete ? ('resolved' as const) : ('geometry-incomplete' as const),
        resolvedSymbolId: symbol.id,
        libraryId: symbol.libraryId,
        candidateSymbolIds: [symbol.id],
        pinCount: symbol.pins.length,
        geometryPinCount,
        ...(symbol.bounds ? { bounds: symbol.bounds } : {}),
      };
    })
    .sort((left, right) => left.componentId.localeCompare(right.componentId));

  return schematicSymbolResolutionReportSchema.parse({
    schemaVersion: '1.0',
    intentId: intent.id,
    valid: !findings.some((finding) => finding.severity === 'error'),
    catalogSymbolCount: catalog.symbols.length,
    components,
    findings: findings.sort((left, right) =>
      `${left.severity}:${left.code}:${left.componentId ?? ''}:${left.symbolAssetId ?? ''}`.localeCompare(
        `${right.severity}:${right.code}:${right.componentId ?? ''}:${right.symbolAssetId ?? ''}`,
      ),
    ),
  });
}

export function symbolResolutionFindingsForPreview(
  report: SchematicSymbolResolutionReport,
): SchematicIntentFinding[] {
  return report.findings.map((finding) => ({
    code: finding.code,
    severity: finding.severity,
    location: {
      objectType: 'component',
      ...(finding.componentId ? { objectId: finding.componentId } : {}),
    },
    message: finding.message,
    remediation: finding.remediation,
  }));
}

function resolveCandidates(
  requested: string,
  symbols: SymbolCatalogRecord[],
): SymbolCatalogRecord[] {
  const normalized = normalizeSymbolId(requested);
  const exact = symbols.filter(
    (symbol) =>
      normalizeSymbolId(symbol.id) === normalized ||
      normalizeSymbolId(symbol.libraryId) === normalized,
  );
  if (exact.length > 0) return exact.sort(bySymbolId);
  return symbols
    .filter((symbol) =>
      [symbol.name, ...symbol.aliases].some((value) => normalizeSymbolId(value) === normalized),
    )
    .sort(bySymbolId);
}

function normalizeSymbolId(value: string): string {
  return value
    .trim()
    .replace(/^symbol:/i, '')
    .toLowerCase();
}

function bySymbolId(left: SymbolCatalogRecord, right: SymbolCatalogRecord): number {
  return left.id.localeCompare(right.id);
}
