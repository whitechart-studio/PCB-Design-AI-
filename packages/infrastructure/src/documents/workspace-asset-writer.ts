import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AssetWriterPort } from '@pcb/core';
import type { WorkspaceAuthorizer } from '../workspace/workspace-boundary.js';

export class WorkspaceAssetWriter implements AssetWriterPort {
  constructor(private readonly workspace: WorkspaceAuthorizer) {}

  async writeText(path: string, content: string): Promise<void> {
    const authorized = await this.workspace.authorizeWrite(path);
    await mkdir(dirname(authorized), { recursive: true });
    await writeFile(authorized, content, { flag: 'w' });
  }
}
