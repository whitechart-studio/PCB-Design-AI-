import { mkdtemp, mkdir, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorkspaceBoundary, WorkspaceBoundaryError } from './workspace-boundary.js';

async function fixture() {
  const parent = await mkdtemp(join(tmpdir(), 'pcb-workspace-test-'));
  const root = join(parent, 'project');
  const output = join(root, 'artifacts');
  const outside = join(parent, 'outside.txt');
  await mkdir(output, { recursive: true });
  await writeFile(join(root, 'board.kicad_pcb'), '(kicad_pcb)');
  await writeFile(outside, 'secret');
  return { root, output, outside };
}

describe('WorkspaceBoundary', () => {
  it('authorizes existing reads inside the canonical workspace', async () => {
    const { root } = await fixture();
    const path = await new WorkspaceBoundary(root).authorizeRead('board.kicad_pcb');
    expect(path).toBe(await realpath(join(root, 'board.kicad_pcb')));
  });

  it('rejects lexical traversal and absolute paths outside the workspace', async () => {
    const { root, outside } = await fixture();
    const boundary = new WorkspaceBoundary(root);
    await expect(boundary.authorizeRead('../outside.txt')).rejects.toBeInstanceOf(
      WorkspaceBoundaryError,
    );
    await expect(boundary.authorizeRead(outside)).rejects.toMatchObject({
      code: 'WORKSPACE_VIOLATION',
      access: 'read',
    });
  });

  it('rejects symlinks that escape the canonical workspace', async () => {
    const { root, outside } = await fixture();
    await symlink(outside, join(root, 'escape'));
    await expect(new WorkspaceBoundary(root).authorizeRead('escape')).rejects.toMatchObject({
      code: 'WORKSPACE_VIOLATION',
    });
  });

  it('applies independent write-root policy to prospective paths', async () => {
    const { root } = await fixture();
    const boundary = new WorkspaceBoundary(root, { writeRoots: ['artifacts'] });
    const canonicalOutput = await realpath(join(root, 'artifacts'));
    await expect(boundary.authorizeWrite('artifacts/release/new.zip')).resolves.toBe(
      join(canonicalOutput, 'release/new.zip'),
    );
    await expect(boundary.authorizeWrite('board.kicad_pcb')).rejects.toMatchObject({
      code: 'WORKSPACE_VIOLATION',
      access: 'write',
    });
  });
});
