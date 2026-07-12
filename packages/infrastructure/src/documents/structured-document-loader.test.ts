import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { designSpecificationSchema } from '@pcb/contracts';
import { WorkspaceBoundary } from '../workspace/workspace-boundary.js';
import { StructuredDocumentLoader } from './structured-document-loader.js';

describe('StructuredDocumentLoader', () => {
  it('loads JSON and YAML inside the workspace', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-documents-'));
    await writeFile(join(root, 'profile.json'), '{"id":"profile:test"}');
    await writeFile(join(root, 'spec.yaml'), 'id: spec:test\ntitle: Test\nversion: "1"\n');
    const loader = new StructuredDocumentLoader(new WorkspaceBoundary(root));
    await expect(loader.load('profile.json')).resolves.toEqual({ id: 'profile:test' });
    expect(designSpecificationSchema.parse(await loader.load('spec.yaml')).id).toBe('spec:test');
  });

  it('reports precise YAML syntax errors', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-documents-'));
    await writeFile(join(root, 'bad.yaml'), 'id: [unterminated');
    const loader = new StructuredDocumentLoader(new WorkspaceBoundary(root));
    await expect(loader.load('bad.yaml')).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });

  it('rejects unsupported formats and workspace escapes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-documents-'));
    await writeFile(join(root, 'data.txt'), 'value');
    const loader = new StructuredDocumentLoader(new WorkspaceBoundary(root));
    await expect(loader.load('data.txt')).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(loader.load('../outside.yaml')).rejects.toMatchObject({
      code: 'WORKSPACE_VIOLATION',
    });
  });
});
