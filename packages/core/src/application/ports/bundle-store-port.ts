import type {
  InstalledKnowledgeBundle,
  KnowledgeBundleLockfile,
  KnowledgeBundleManifest,
  KnowledgeBundleRegistry,
} from '@pcb/contracts';

export interface BundleStorePort {
  install(manifest: KnowledgeBundleManifest): Promise<InstalledKnowledgeBundle>;
  registry(): Promise<KnowledgeBundleRegistry>;
  lock(): Promise<KnowledgeBundleLockfile>;
}
