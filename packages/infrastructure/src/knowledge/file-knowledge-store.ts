import { createHash, randomUUID } from 'node:crypto';
import { access, copyFile, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname } from 'node:path';
import {
  knowledgeCatalogSchema,
  recordDecisionInputSchema,
  type EngineeringDecision,
  type KnowledgeCatalog,
  type KnowledgeSource,
  type RecordDecisionInput,
} from '@pcb/contracts';
import { PcbError, type KnowledgeStorePort } from '@pcb/core';
import type { WorkspaceAuthorizer } from '../workspace/workspace-boundary.js';

const EMPTY_CATALOG: KnowledgeCatalog = { schemaVersion: '1.0', sources: [], decisions: [] };

export class FileKnowledgeStore implements KnowledgeStorePort {
  private mutation = Promise.resolve();

  constructor(
    private readonly workspace: WorkspaceAuthorizer,
    private readonly root = '.pcb/knowledge',
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async ingest(input: Parameters<KnowledgeStorePort['ingest']>[0]): Promise<KnowledgeSource> {
    return this.exclusive(async () => {
      const sourcePath = await this.workspace.authorizeRead(input.path);
      const content = await readFile(sourcePath);
      const digest = sha256(content);
      const objectRelativePath = `${this.root}/objects/${digest}`;
      const objectPath = await this.workspace.authorizeWrite(objectRelativePath);
      await mkdir(dirname(objectPath), { recursive: true });
      if (!(await exists(objectPath))) await copyFile(sourcePath, objectPath);
      const source: KnowledgeSource = {
        schemaVersion: '1.0',
        id: `source:${stableHash({ digest, ...input.metadata }).slice(0, 24)}`,
        ...input.metadata,
        checksum: `sha256:${digest}`,
        byteLength: (await stat(sourcePath)).size,
        mediaType: mediaType(sourcePath),
        originalFilename: basename(sourcePath),
        contentPath: objectRelativePath,
        ingestedAt: this.clock().toISOString(),
      };
      const catalog = await this.readCatalog();
      const existing = catalog.sources.find(({ id }) => id === source.id);
      if (existing) return existing;
      await this.writeCatalog({ ...catalog, sources: [...catalog.sources, source].sort(byId) });
      return source;
    });
  }

  async recordDecision(input: RecordDecisionInput): Promise<EngineeringDecision> {
    return this.exclusive(async () => {
      const parsed = recordDecisionInputSchema.parse(input);
      const catalog = await this.readCatalog();
      const knownSources = new Set(catalog.sources.map(({ id }) => id));
      const missing = parsed.claims
        .flatMap(({ evidence }) => evidence.map(({ sourceId }) => sourceId))
        .filter((sourceId) => !knownSources.has(sourceId));
      if (missing.length)
        throw new PcbError(
          'INVALID_REQUEST',
          `Unknown evidence sources: ${[...new Set(missing)].join(', ')}`,
          'Ingest every cited source before recording the decision.',
        );
      const normalized = { ...parsed, schemaVersion: '1.0' as const };
      const decision: EngineeringDecision = {
        ...normalized,
        id: `decision:${stableHash({ ...normalized, recordedAt: undefined }).slice(0, 24)}`,
        recordedAt: parsed.recordedAt ?? this.clock().toISOString(),
      };
      const existing = catalog.decisions.find(({ id }) => id === decision.id);
      if (existing) return existing;
      await this.writeCatalog({
        ...catalog,
        decisions: [...catalog.decisions, decision].sort(byId),
      });
      return decision;
    });
  }

  catalog(): Promise<KnowledgeCatalog> {
    return this.readCatalog();
  }

  private async readCatalog(): Promise<KnowledgeCatalog> {
    const relativePath = `${this.root}/catalog.json`;
    const path = await this.workspace.authorizeWrite(relativePath);
    if (!(await exists(path))) return structuredClone(EMPTY_CATALOG);
    const authorized = await this.workspace.authorizeRead(relativePath);
    return knowledgeCatalogSchema.parse(JSON.parse(await readFile(authorized, 'utf8')));
  }

  private async writeCatalog(catalog: KnowledgeCatalog): Promise<void> {
    const relativePath = `${this.root}/catalog.json`;
    const destination = await this.workspace.authorizeWrite(relativePath);
    await mkdir(dirname(destination), { recursive: true });
    const temporary = await this.workspace.authorizeWrite(`${relativePath}.${randomUUID()}.tmp`);
    await writeFile(
      temporary,
      `${JSON.stringify(knowledgeCatalogSchema.parse(catalog), null, 2)}\n`,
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

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}
function stableHash(value: unknown): string {
  return sha256(JSON.stringify(sortObject(value)));
}
function sortObject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortObject);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, sortObject(item)]),
    );
  return value;
}
function byId<T extends { id: string }>(left: T, right: T): number {
  return left.id.localeCompare(right.id);
}
async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
function mediaType(path: string): string {
  return (
    (
      {
        '.pdf': 'application/pdf',
        '.json': 'application/json',
        '.md': 'text/markdown',
        '.txt': 'text/plain',
      } as Record<string, string>
    )[extname(path).toLowerCase()] ?? 'application/octet-stream'
  );
}
