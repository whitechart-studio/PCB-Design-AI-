import { access, readFile } from 'node:fs/promises';
import type { AssetReaderPort } from '@pcb/core';
import type { WorkspaceAuthorizer } from '../workspace/workspace-boundary.js';

export class WorkspaceAssetReader implements AssetReaderPort {
  constructor(private readonly workspace: WorkspaceAuthorizer) {}
  async readText(path: string): Promise<string> {
    return readFile(await this.workspace.authorizeRead(path), 'utf8');
  }
  async exists(path: string): Promise<boolean> {
    try {
      await access(await this.workspace.authorizeRead(path));
      return true;
    } catch {
      return false;
    }
  }
}
