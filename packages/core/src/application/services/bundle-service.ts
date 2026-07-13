import { ZodError } from 'zod';
import {
  knowledgeBundleManifestSchema,
  type InstalledKnowledgeBundle,
  type KnowledgeBundleLockfile,
  type KnowledgeBundleRegistry,
} from '@pcb/contracts';
import type { BundleStorePort } from '../ports/bundle-store-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

export class BundleService {
  constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly store: BundleStorePort,
  ) {}

  async install(path: string): Promise<InstalledKnowledgeBundle> {
    try {
      const manifest = knowledgeBundleManifestSchema.parse(await this.documents.load(path));
      return this.store.install(manifest);
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Bundle manifest is invalid: ${error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join('; ')}`,
          'Correct the bundle manifest fields and retry.',
          { cause: error },
        );
      throw error;
    }
  }

  list(): Promise<KnowledgeBundleRegistry> {
    return this.store.registry();
  }

  async inspect(id: string): Promise<InstalledKnowledgeBundle> {
    const registry = await this.store.registry();
    const bundle = registry.bundles.find((candidate) => candidate.id === id);
    if (!bundle)
      throw new PcbError(
        'INVALID_REQUEST',
        `Unknown knowledge bundle ${id}.`,
        'Install the bundle manifest first or inspect an installed bundle ID.',
      );
    return bundle;
  }

  lock(): Promise<KnowledgeBundleLockfile> {
    return this.store.lock();
  }
}
