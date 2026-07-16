import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LearnedReferenceSchematicPattern, SymbolCatalogRecord } from '@pcb/contracts';
import { WorkspaceBoundary } from '../workspace/workspace-boundary.js';
import { FileSchematicKnowledgeStore } from './file-schematic-knowledge-store.js';

const symbol: SymbolCatalogRecord = {
  schemaVersion: '1.0',
  id: 'symbol:REGULATOR',
  libraryId: 'REGULATOR',
  name: 'REGULATOR',
  sourcePath: 'regulator.kicad_sym',
  sourceHash: `sha256:${'b'.repeat(64)}`,
  aliases: [],
  properties: {},
  pins: [
    {
      number: '1',
      name: 'VIN',
      electricalType: 'power_in',
      unit: 1,
      hidden: false,
      source: { path: 'regulator.kicad_sym', line: 2 },
    },
  ],
};

const referencePattern: LearnedReferenceSchematicPattern = {
  schemaVersion: '1.0',
  id: 'pattern:reference:demo',
  sourcePath: 'demo.kicad_sch',
  sourceHash: `sha256:${'c'.repeat(64)}`,
  title: 'demo',
  counts: {
    sheets: 1,
    symbols: 1,
    wires: 1,
    labels: 1,
    junctions: 0,
    nets: 1,
    unconnectedPins: 0,
  },
  hierarchy: {
    pageCount: 1,
    maxDepth: 0,
    crossSheetNetCount: 0,
    unresolvedLabelCount: 0,
  },
  componentFamilies: [{ libraryId: 'Device:R', value: '10k', references: ['R1'], count: 1 }],
  netDomains: [{ name: 'VIN', domain: 'power', aliases: ['VIN'], endpointCount: 1 }],
  findings: [],
};

describe('FileSchematicKnowledgeStore', () => {
  it('persists catalog records under the configured workspace write root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-schematic-kb-'));
    const store = new FileSchematicKnowledgeStore(
      new WorkspaceBoundary(root, { writeRoots: ['.pcb/schematic-kb'] }),
    );
    await store.upsertSymbols([symbol]);
    await store.upsertSymbols([{ ...symbol, aliases: ['ldo'] }]);
    await store.upsertReferencePatterns([referencePattern]);
    await store.upsertReferencePatterns([
      { ...referencePattern, title: 'demo updated', componentFamilies: [] },
    ]);
    expect((await store.catalog()).symbols).toHaveLength(1);
    expect((await store.catalog()).symbols[0]?.aliases).toEqual(['ldo']);
    expect((await store.catalog()).referencePatterns).toEqual([
      expect.objectContaining({ id: 'pattern:reference:demo', title: 'demo updated' }),
    ]);
    expect(
      JSON.parse(await readFile(join(root, '.pcb/schematic-kb/catalog.json'), 'utf8')),
    ).toMatchObject({
      schemaVersion: '1.0',
      referencePatterns: [{ id: 'pattern:reference:demo' }],
    });
  });
});
