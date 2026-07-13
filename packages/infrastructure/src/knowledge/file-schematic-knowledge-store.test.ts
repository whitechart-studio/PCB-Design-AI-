import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SymbolCatalogRecord } from '@pcb/contracts';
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

describe('FileSchematicKnowledgeStore', () => {
  it('persists catalog records under the configured workspace write root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-schematic-kb-'));
    const store = new FileSchematicKnowledgeStore(
      new WorkspaceBoundary(root, { writeRoots: ['.pcb/schematic-kb'] }),
    );
    await store.upsertSymbols([symbol]);
    await store.upsertSymbols([{ ...symbol, aliases: ['ldo'] }]);
    expect((await store.catalog()).symbols).toHaveLength(1);
    expect((await store.catalog()).symbols[0]?.aliases).toEqual(['ldo']);
    expect(
      JSON.parse(await readFile(join(root, '.pcb/schematic-kb/catalog.json'), 'utf8')),
    ).toMatchObject({ schemaVersion: '1.0' });
  });
});
