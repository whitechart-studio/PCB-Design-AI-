import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { PcbError, type AssetWriterPort, type ExclusiveAssetWriterPort } from '@pcb/core';
import type { WorkspaceAuthorizer } from '../workspace/workspace-boundary.js';

export class WorkspaceAssetWriter implements AssetWriterPort, ExclusiveAssetWriterPort {
  constructor(private readonly workspace: WorkspaceAuthorizer) {}

  async writeText(path: string, content: string): Promise<void> {
    const authorized = await this.workspace.authorizeWrite(path);
    await mkdir(dirname(authorized), { recursive: true });
    await writeFile(authorized, content, { flag: 'w' });
  }

  async writeTextExclusive(path: string, content: string): Promise<void> {
    const authorized = await this.workspace.authorizeWrite(path);
    await mkdir(dirname(authorized), { recursive: true });
    try {
      await writeFile(authorized, content, { flag: 'wx' });
    } catch (error) {
      if (hasCode(error, 'EEXIST'))
        throw new PcbError(
          'ENGINEERING_VALIDATION_FAILED',
          `Refusing to overwrite existing artifact ${path}.`,
          'Choose a new output path and preview the schematic QA repair again.',
          { cause: error },
        );
      throw error;
    }
  }
}

function hasCode(error: unknown, code: string): error is Error & { code: string } {
  return error instanceof Error && 'code' in error && error.code === code;
}
