import { ingestKnowledgeSourceInputSchema, recordDecisionInputSchema } from '@pcb/contracts';
import type { KnowledgeStorePort } from '../ports/knowledge-store-port.js';

export class KnowledgeService {
  constructor(private readonly store: KnowledgeStorePort) {}

  ingest(input: unknown) {
    const parsed = ingestKnowledgeSourceInputSchema.parse(input);
    const { path } = parsed;
    const metadata = {
      kind: parsed.kind,
      title: parsed.title,
      version: parsed.version,
      license: parsed.license,
      access: parsed.access,
      lifecycle: parsed.lifecycle,
    };
    return this.store.ingest({ path, metadata });
  }

  recordDecision(input: unknown) {
    return this.store.recordDecision(recordDecisionInputSchema.parse(input));
  }

  catalog() {
    return this.store.catalog();
  }
}
