import { describe, expect, it } from 'vitest';
import type {
  FootprintCatalogRecord,
  LearnedReferenceSchematicPattern,
  SchematicIntent,
  SchematicKnowledgeCatalog,
  SymbolCatalogRecord,
} from '@pcb/contracts';
import type { SchematicKnowledgeStorePort } from '../ports/schematic-knowledge-store-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import {
  resolveIntentSymbols,
  SchematicSymbolResolutionService,
} from './schematic-symbol-resolution-service.js';

const fingerprint = `sha256:${'a'.repeat(64)}`;

const intent: SchematicIntent = {
  schemaVersion: '1.0',
  id: 'intent:symbol-resolution',
  title: 'Symbol resolution',
  unallocatedRequirementIds: [],
  sheets: [
    { id: 'sheet:root', name: 'Root', file: 'main.kicad_sch', requirementIds: [], evidenceIds: [] },
  ],
  components: [
    {
      id: 'component:u1',
      reference: 'U1',
      value: 'Controller',
      sheetId: 'sheet:root',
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

describe('SchematicSymbolResolutionService', () => {
  it('resolves exact catalog symbol IDs with pin geometry metadata', () => {
    const report = resolveIntentSymbols(intent, catalog([symbol({ id: 'symbol:mcu' })]));

    expect(report).toMatchObject({
      schemaVersion: '1.0',
      intentId: 'intent:symbol-resolution',
      valid: true,
      catalogSymbolCount: 1,
      findings: [],
      components: [
        {
          componentId: 'component:u1',
          reference: 'U1',
          requestedSymbolAssetId: 'symbol:mcu',
          status: 'resolved',
          resolvedSymbolId: 'symbol:mcu',
          libraryId: 'Device:MCU',
          candidateSymbolIds: ['symbol:mcu'],
          pinCount: 1,
          geometryPinCount: 1,
          bounds: { minXmm: 0, minYmm: 0, maxXmm: 10, maxYmm: 5, widthMm: 10, heightMm: 5 },
        },
      ],
    });
  });

  it('accepts KiCad library IDs and alias fallbacks but reports ambiguous aliases', () => {
    const libraryMatch = resolveIntentSymbols(
      { ...intent, components: [{ ...intent.components[0]!, symbol: asset('Device:MCU') }] },
      catalog([symbol({ id: 'symbol:mcu' })]),
    );
    expect(libraryMatch.components[0]).toMatchObject({ status: 'resolved' });

    const ambiguous = resolveIntentSymbols(
      { ...intent, components: [{ ...intent.components[0]!, symbol: asset('controller') }] },
      catalog([
        symbol({ id: 'symbol:a', aliases: ['controller'] }),
        symbol({ id: 'symbol:b', aliases: ['controller'] }),
      ]),
    );
    expect(ambiguous.valid).toBe(false);
    expect(ambiguous.components[0]).toMatchObject({
      status: 'ambiguous',
      candidateSymbolIds: ['symbol:a', 'symbol:b'],
    });
    expect(ambiguous.findings).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'SCH_SYMBOL_AMBIGUOUS' })]),
    );
  });

  it('blocks populated catalogs when requested symbols are missing', () => {
    const report = resolveIntentSymbols(intent, catalog([symbol({ id: 'symbol:other' })]));

    expect(report.valid).toBe(false);
    expect(report.components[0]).toMatchObject({
      status: 'missing',
      requestedSymbolAssetId: 'symbol:mcu',
    });
    expect(report.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'SCH_SYMBOL_MISSING',
          severity: 'error',
          componentId: 'component:u1',
        }),
      ]),
    );
  });

  it('warns but remains valid for empty catalogs and incomplete symbol geometry', () => {
    const empty = resolveIntentSymbols(intent, catalog([]));
    expect(empty.valid).toBe(true);
    expect(empty.components[0]).toMatchObject({ status: 'catalog-empty' });
    expect(empty.findings).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'SCH_SYMBOL_CATALOG_EMPTY' })]),
    );

    const incomplete = resolveIntentSymbols(
      intent,
      catalog([symbol({ id: 'symbol:mcu', withGeometry: false })]),
    );
    expect(incomplete.valid).toBe(true);
    expect(incomplete.components[0]).toMatchObject({
      status: 'geometry-incomplete',
      pinCount: 1,
      geometryPinCount: 0,
    });
    expect(incomplete.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'SCH_SYMBOL_GEOMETRY_INCOMPLETE', severity: 'warning' }),
      ]),
    );
  });

  it('loads schematic intent documents and resolves against the knowledge store', async () => {
    const service = new SchematicSymbolResolutionService(
      new FakeDocuments(intent),
      new FakeStore(catalog([symbol({ id: 'symbol:mcu' })])),
    );

    await expect(service.resolveIntent('intent.yaml')).resolves.toMatchObject({
      valid: true,
      components: [expect.objectContaining({ status: 'resolved' })],
    });
  });
});

function asset(assetId: string) {
  return { assetId, revision: '1', fingerprint, validationManifestId: `manifest:${assetId}` };
}

function catalog(symbols: SymbolCatalogRecord[]): SchematicKnowledgeCatalog {
  return { schemaVersion: '1.0', symbols, footprints: [], referencePatterns: [] };
}

function symbol(options: {
  id: string;
  aliases?: string[];
  withGeometry?: boolean;
}): SymbolCatalogRecord {
  return {
    schemaVersion: '1.0',
    id: options.id,
    libraryId: 'Device:MCU',
    name: options.id.replace(/^symbol:/, '').toUpperCase(),
    sourcePath: 'libraries/Device.kicad_sym',
    sourceHash: fingerprint,
    aliases: options.aliases ?? [],
    properties: {},
    bounds: { minXmm: 0, minYmm: 0, maxXmm: 10, maxYmm: 5, widthMm: 10, heightMm: 5 },
    pins: [
      {
        number: '1',
        name: 'VIN',
        electricalType: 'power_in',
        unit: 1,
        hidden: false,
        ...(options.withGeometry === false
          ? {}
          : {
              geometry: {
                position: { xMm: 0, yMm: 0 },
                angleDeg: 0,
                lengthMm: 2.54,
                connectionPoint: { xMm: -2.54, yMm: 0 },
                graphicEnd: { xMm: 0, yMm: 0 },
              },
            }),
        source: { path: 'libraries/Device.kicad_sym', line: 1 },
      },
    ],
  };
}

class FakeDocuments implements StructuredDocumentPort {
  constructor(private readonly value: unknown) {}
  load(): Promise<unknown> {
    return Promise.resolve(this.value);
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
