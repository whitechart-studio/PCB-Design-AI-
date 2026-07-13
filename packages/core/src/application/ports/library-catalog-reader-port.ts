import type { FootprintCatalogRecord, SymbolCatalogRecord } from '@pcb/contracts';

export interface LibraryCatalogReaderPort {
  readSymbols(path: string): Promise<SymbolCatalogRecord[]>;
  readFootprints(path: string): Promise<FootprintCatalogRecord[]>;
}
