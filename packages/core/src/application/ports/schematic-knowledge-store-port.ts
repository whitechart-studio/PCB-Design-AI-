import type {
  FootprintCatalogRecord,
  SchematicKnowledgeCatalog,
  SymbolCatalogRecord,
} from '@pcb/contracts';

export interface SchematicKnowledgeStorePort {
  upsertSymbols(records: SymbolCatalogRecord[]): Promise<SymbolCatalogRecord[]>;
  upsertFootprints(records: FootprintCatalogRecord[]): Promise<FootprintCatalogRecord[]>;
  catalog(): Promise<SchematicKnowledgeCatalog>;
}
