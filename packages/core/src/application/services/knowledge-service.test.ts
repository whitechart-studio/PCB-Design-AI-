import { describe, expect, it } from 'vitest';
import type { KnowledgeCatalog, KnowledgeSource } from '@pcb/contracts';
import type { KnowledgeStorePort } from '../ports/knowledge-store-port.js';
import { KnowledgeService } from './knowledge-service.js';

const source: KnowledgeSource = {
  schemaVersion: '1.0',
  id: 'source:test',
  kind: 'datasheet',
  title: 'Test',
  version: 'A',
  checksum: `sha256:${'a'.repeat(64)}`,
  byteLength: 1,
  mediaType: 'text/plain',
  originalFilename: 'test.txt',
  license: 'public',
  access: 'public',
  lifecycle: 'approved',
  contentPath: '.pcb/knowledge/objects/a',
  ingestedAt: '2026-01-01T00:00:00.000Z',
};

class FakeStore implements KnowledgeStorePort {
  ingested: Parameters<KnowledgeStorePort['ingest']>[0] | undefined;
  ingest(input: Parameters<KnowledgeStorePort['ingest']>[0]) {
    this.ingested = input;
    return Promise.resolve(source);
  }
  recordDecision: KnowledgeStorePort['recordDecision'] = () => Promise.reject(new Error('unused'));
  catalog(): Promise<KnowledgeCatalog> {
    return Promise.resolve({ schemaVersion: '1.0', sources: [source], decisions: [] });
  }
}

describe('KnowledgeService', () => {
  it('validates and normalizes ingestion before calling storage', async () => {
    const store = new FakeStore();
    await new KnowledgeService(store).ingest({
      path: 'test.txt',
      kind: 'datasheet',
      title: 'Test',
      version: 'A',
      license: 'public',
      access: 'public',
    });
    expect(store.ingested?.metadata.lifecycle).toBe('draft');
  });

  it('rejects invalid source kinds before storage', () => {
    const store = new FakeStore();
    expect(() => new KnowledgeService(store).ingest({ path: 'x', kind: 'web-page' })).toThrow();
    expect(store.ingested).toBeUndefined();
  });
});
