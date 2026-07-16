import type {
  FootprintCatalogRecord,
  LearnedReferenceSchematicPattern,
  SchematicKnowledgeCatalog,
  SymbolCatalogRecord,
} from '@pcb/contracts';

export interface SchematicKnowledgeStorePort {
  upsertSymbols(records: SymbolCatalogRecord[]): Promise<SymbolCatalogRecord[]>;
  upsertFootprints(records: FootprintCatalogRecord[]): Promise<FootprintCatalogRecord[]>;
  upsertReferencePatterns(
    records: LearnedReferenceSchematicPattern[],
  ): Promise<LearnedReferenceSchematicPattern[]>;
  catalog(): Promise<SchematicKnowledgeCatalog>;
}
