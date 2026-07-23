import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  schematicKnowledgeCatalogSchema,
  type FootprintCatalogRecord,
  type LearnedReferenceSchematicPattern,
  type SchematicKnowledgeCatalog,
  type SymbolCatalogRecord,
} from '@pcb/contracts';
import type { SchematicKnowledgeStorePort } from '@pcb/core';
import type { WorkspaceAuthorizer } from '../workspace/workspace-boundary.js';

const EMPTY_CATALOG: SchematicKnowledgeCatalog = {
  schemaVersion: '1.0',
  symbols: [],
  footprints: [],
  referencePatterns: [],
};

export class FileSchematicKnowledgeStore implements SchematicKnowledgeStorePort {
  private mutation = Promise.resolve();

  constructor(
    private readonly workspace: WorkspaceAuthorizer,
    private readonly path = '.pcb/schematic-kb/catalog.json',
  ) {}

  async upsertSymbols(records: SymbolCatalogRecord[]): Promise<SymbolCatalogRecord[]> {
    return this.exclusive(async () => {
      const catalog = await this.readCatalog();
      const symbols = mergeById(catalog.symbols, records);
      await this.writeCatalog({ ...catalog, symbols });
      return records;
    });
  }

  async upsertFootprints(records: FootprintCatalogRecord[]): Promise<FootprintCatalogRecord[]> {
    return this.exclusive(async () => {
      const catalog = await this.readCatalog();
      const footprints = mergeById(catalog.footprints, records);
      await this.writeCatalog({ ...catalog, footprints });
      return records;
    });
  }

  async upsertReferencePatterns(
    records: LearnedReferenceSchematicPattern[],
  ): Promise<LearnedReferenceSchematicPattern[]> {
    return this.exclusive(async () => {
      const catalog = await this.readCatalog();
      const referencePatterns = mergeById(catalog.referencePatterns, records);
      await this.writeCatalog({ ...catalog, referencePatterns });
      return records;
    });
  }

  catalog(): Promise<SchematicKnowledgeCatalog> {
    return this.readCatalog();
  }

  private async readCatalog(): Promise<SchematicKnowledgeCatalog> {
    const destination = await this.workspace.authorizeWrite(this.path);
    if (!(await exists(destination))) return structuredClone(EMPTY_CATALOG);
    const source = await this.workspace.authorizeRead(this.path);
    return schematicKnowledgeCatalogSchema.parse(JSON.parse(await readFile(source, 'utf8')));
  }

  private async writeCatalog(catalog: SchematicKnowledgeCatalog): Promise<void> {
    const destination = await this.workspace.authorizeWrite(this.path);
    await mkdir(dirname(destination), { recursive: true });
    const temporary = await this.workspace.authorizeWrite(`${this.path}.${randomUUID()}.tmp`);
    await writeFile(
      temporary,
      `${JSON.stringify(schematicKnowledgeCatalogSchema.parse(catalog), null, 2)}\n`,
      { flag: 'wx' },
    );
    await rename(temporary, destination);
  }

  private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.mutation.then(operation, operation);
    this.mutation = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}

function mergeById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const values = new Map(existing.map((record) => [record.id, record]));
  for (const record of incoming) values.set(record.id, record);
  return [...values.values()].sort((left, right) => left.id.localeCompare(right.id));
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
