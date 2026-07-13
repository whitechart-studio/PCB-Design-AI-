import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  installedKnowledgeBundleSchema,
  knowledgeBundleLockfileSchema,
  knowledgeBundleRegistrySchema,
  type InstalledKnowledgeBundle,
  type KnowledgeBundleLockfile,
  type KnowledgeBundleManifest,
  type KnowledgeBundleRegistry,
} from '@pcb/contracts';
import type { BundleStorePort } from '@pcb/core';
import type { WorkspaceAuthorizer } from '../workspace/workspace-boundary.js';

const EMPTY_REGISTRY: KnowledgeBundleRegistry = { schemaVersion: '1.0', bundles: [] };

export class FileBundleStore implements BundleStorePort {
  private mutation = Promise.resolve();

  constructor(
    private readonly workspace: WorkspaceAuthorizer,
    private readonly root = '.pcb/bundles',
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async install(manifest: KnowledgeBundleManifest): Promise<InstalledKnowledgeBundle> {
    return this.exclusive(async () => {
      const bundle = installedKnowledgeBundleSchema.parse({
        ...manifest,
        installedAt: this.clock().toISOString(),
        manifestHash: `sha256:${stableHash(manifest)}`,
      });
      const registry = await this.readRegistry();
      const bundles = [
        ...registry.bundles.filter(
          (candidate) => candidate.id !== bundle.id || candidate.version !== bundle.version,
        ),
        bundle,
      ].sort(byIdVersion);
      await this.writeRegistry({ schemaVersion: '1.0', bundles });
      return bundle;
    });
  }

  registry(): Promise<KnowledgeBundleRegistry> {
    return this.readRegistry();
  }

  async lock(): Promise<KnowledgeBundleLockfile> {
    return this.exclusive(async () => {
      const registry = await this.readRegistry();
      const lockfile = knowledgeBundleLockfileSchema.parse({
        schemaVersion: '1.0',
        lockedAt: this.clock().toISOString(),
        bundles: registry.bundles.map((bundle) => ({
          id: bundle.id,
          name: bundle.name,
          version: bundle.version,
          manifestHash: bundle.manifestHash,
          trustState: bundle.trustState,
          domains: bundle.domains,
        })),
      });
      await this.writeJson('lock.json', lockfile);
      return lockfile;
    });
  }

  private async readRegistry(): Promise<KnowledgeBundleRegistry> {
    const relativePath = `${this.root}/registry.json`;
    const destination = await this.workspace.authorizeWrite(relativePath);
    if (!(await exists(destination))) return structuredClone(EMPTY_REGISTRY);
    const source = await this.workspace.authorizeRead(relativePath);
    return knowledgeBundleRegistrySchema.parse(JSON.parse(await readFile(source, 'utf8')));
  }

  private writeRegistry(registry: KnowledgeBundleRegistry): Promise<void> {
    return this.writeJson('registry.json', knowledgeBundleRegistrySchema.parse(registry));
  }

  private async writeJson(relativeName: string, value: unknown): Promise<void> {
    const relativePath = `${this.root}/${relativeName}`;
    const destination = await this.workspace.authorizeWrite(relativePath);
    await mkdir(dirname(destination), { recursive: true });
    const temporary = await this.workspace.authorizeWrite(`${relativePath}.${randomUUID()}.tmp`);
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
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

function stableHash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(sortObject(value)))
    .digest('hex');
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

function byIdVersion(left: InstalledKnowledgeBundle, right: InstalledKnowledgeBundle): number {
  return left.id.localeCompare(right.id) || left.version.localeCompare(right.version);
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
