import type {
  EngineeringDecision,
  KnowledgeCatalog,
  KnowledgeSource,
  RecordDecisionInput,
} from '@pcb/contracts';

export interface KnowledgeStorePort {
  ingest(input: {
    path: string;
    metadata: Omit<
      KnowledgeSource,
      | 'schemaVersion'
      | 'id'
      | 'checksum'
      | 'byteLength'
      | 'mediaType'
      | 'originalFilename'
      | 'contentPath'
      | 'ingestedAt'
    >;
  }): Promise<KnowledgeSource>;
  recordDecision(input: RecordDecisionInput): Promise<EngineeringDecision>;
  catalog(): Promise<KnowledgeCatalog>;
}
