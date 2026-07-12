import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  engineeringClaimSchema,
  knowledgeSourceSchema,
  recordDecisionInputSchema,
} from './knowledge.js';

describe('knowledge contracts', () => {
  it('rejects a supported claim without evidence', () => {
    expect(() =>
      engineeringClaimSchema.parse({
        id: 'claim:voltage',
        statement: 'Use 5 V.',
        evidence: [],
        assumptions: [],
        confidence: 0.9,
        affectedObjects: [],
        support: 'supported',
      }),
    ).toThrow(/require evidence/);
  });

  it('accepts a complete versioned source record', () => {
    expect(
      knowledgeSourceSchema.parse({
        schemaVersion: '1.0',
        id: 'source:abc',
        kind: 'datasheet',
        title: 'Regulator',
        version: 'A',
        checksum: `sha256:${'a'.repeat(64)}`,
        byteLength: 10,
        mediaType: 'application/pdf',
        originalFilename: 'regulator.pdf',
        license: 'vendor',
        access: 'public',
        lifecycle: 'approved',
        contentPath: '.pcb/knowledge/objects/abc',
        ingestedAt: '2026-01-01T00:00:00.000Z',
      }).id,
    ).toBe('source:abc');
  });

  it('keeps repository fixtures conformant with v1 schemas', async () => {
    const load = async (path: string): Promise<unknown> =>
      JSON.parse(await readFile(path, 'utf8')) as unknown;
    expect(
      knowledgeSourceSchema.parse(await load('fixtures/knowledge/source-record.v1.json'))
        .schemaVersion,
    ).toBe('1.0');
    expect(
      recordDecisionInputSchema.parse(await load('fixtures/knowledge/decision-input.v1.json'))
        .claims,
    ).toHaveLength(1);
  });
});
