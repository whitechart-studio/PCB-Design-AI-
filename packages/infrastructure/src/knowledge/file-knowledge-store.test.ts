import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorkspaceBoundary } from '../workspace/workspace-boundary.js';
import { FileKnowledgeStore } from './file-knowledge-store.js';

describe('FileKnowledgeStore', () => {
  it('ingests content deterministically and records cited decisions', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-knowledge-'));
    await writeFile(join(root, 'datasheet.pdf'), 'stable vendor content');
    const boundary = new WorkspaceBoundary(root, { writeRoots: ['.pcb/knowledge'] });
    const store = new FileKnowledgeStore(
      boundary,
      '.pcb/knowledge',
      () => new Date('2026-01-01T00:00:00Z'),
    );
    const metadata = {
      kind: 'datasheet' as const,
      title: 'Power IC',
      version: 'A',
      license: 'vendor',
      access: 'public' as const,
      lifecycle: 'approved' as const,
    };
    const first = await store.ingest({ path: 'datasheet.pdf', metadata });
    const second = await store.ingest({ path: 'datasheet.pdf', metadata });
    expect(second).toEqual(first);
    expect(first.checksum).toMatch(/^sha256:/);

    const decision = await store.recordDecision({
      schemaVersion: '1.0',
      title: 'Input voltage',
      recommendation: 'Use 5 V',
      rationale: 'Vendor limit',
      author: 'engineer',
      affectedObjects: ['rail:vin'],
      claims: [
        {
          id: 'claim:vin',
          statement: 'Maximum is 6 V',
          evidence: [{ sourceId: first.id, locator: 'page 3' }],
          assumptions: [],
          confidence: 0.98,
          affectedObjects: ['rail:vin'],
          support: 'supported',
        },
      ],
    });
    expect(decision.id).toMatch(/^decision:/);
    expect((await store.catalog()).decisions).toHaveLength(1);
    expect(
      JSON.parse(await readFile(join(root, '.pcb/knowledge/catalog.json'), 'utf8')),
    ).toMatchObject({ schemaVersion: '1.0' });
  });

  it('rejects decisions referencing unknown evidence', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-knowledge-'));
    const store = new FileKnowledgeStore(
      new WorkspaceBoundary(root, { writeRoots: ['.pcb/knowledge'] }),
    );
    await expect(
      store.recordDecision({
        schemaVersion: '1.0',
        title: 'Bad',
        recommendation: 'None',
        rationale: 'None',
        author: 'engineer',
        affectedObjects: [],
        claims: [
          {
            id: 'claim:x',
            statement: 'Unknown',
            evidence: [{ sourceId: 'source:missing', locator: 'page 1' }],
            assumptions: [],
            confidence: 0.5,
            affectedObjects: [],
            support: 'supported',
          },
        ],
      }),
    ).rejects.toThrow(/Unknown evidence/);
  });
});
