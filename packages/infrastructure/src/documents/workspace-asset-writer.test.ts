import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorkspaceBoundary } from '../workspace/workspace-boundary.js';
import { WorkspaceAssetWriter } from './workspace-asset-writer.js';

describe('WorkspaceAssetWriter', () => {
  it('creates an exclusive artifact and refuses to overwrite it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-asset-writer-'));
    const writer = new WorkspaceAssetWriter(
      new WorkspaceBoundary(root, { writeRoots: ['artifacts'] }),
    );

    await writer.writeTextExclusive('artifacts/repaired.json', '{"revision":1}\n');
    await expect(
      writer.writeTextExclusive('artifacts/repaired.json', '{"revision":2}\n'),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
    await expect(readFile(join(root, 'artifacts/repaired.json'), 'utf8')).resolves.toBe(
      '{"revision":1}\n',
    );
  });
});
