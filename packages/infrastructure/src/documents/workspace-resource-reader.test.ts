import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorkspaceBoundary } from '../workspace/workspace-boundary.js';
import { WorkspaceResourceReader } from './workspace-resource-reader.js';

describe('WorkspaceResourceReader', () => {
  it('returns deterministic metadata and bounded text for workspace files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-resource-reader-'));
    const content = '{"status":"approved"}\n';
    await writeFile(join(root, 'summary.json'), content);
    const reader = new WorkspaceResourceReader(new WorkspaceBoundary(root));
    const expectedHash = `sha256:${createHash('sha256').update(content).digest('hex')}`;

    await expect(reader.inspect('summary.json', 1024)).resolves.toEqual({
      bytes: Buffer.byteLength(content),
      sha256: expectedHash,
    });
    await expect(reader.readText('summary.json', 1024)).resolves.toEqual({
      bytes: Buffer.byteLength(content),
      sha256: expectedHash,
      text: content,
    });
  });

  it('rejects oversized, non-file, and out-of-workspace resources', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-resource-reader-'));
    await writeFile(join(root, 'large.txt'), 'oversized');
    await mkdir(join(root, 'directory'));
    const reader = new WorkspaceResourceReader(new WorkspaceBoundary(root));

    await expect(reader.inspect('large.txt', 4)).rejects.toMatchObject({
      code: 'OUTPUT_LIMIT_EXCEEDED',
    });
    await expect(reader.inspect('directory', 1024)).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(reader.inspect('../outside.txt', 1024)).rejects.toMatchObject({
      code: 'WORKSPACE_VIOLATION',
    });
  });
});
