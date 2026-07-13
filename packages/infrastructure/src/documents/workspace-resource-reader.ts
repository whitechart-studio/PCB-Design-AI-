import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { PcbError, type ResourceContentPort } from '@pcb/core';
import type { WorkspaceAuthorizer } from '../workspace/workspace-boundary.js';

export class WorkspaceResourceReader implements ResourceContentPort {
  public constructor(private readonly workspace: WorkspaceAuthorizer) {}

  public async inspect(path: string, maximumBytes: number) {
    const content = await this.scan(path, maximumBytes, false);
    return { bytes: content.bytes, sha256: content.sha256 };
  }

  public async readText(path: string, maximumBytes: number) {
    const content = await this.scan(path, maximumBytes, true);
    return { bytes: content.bytes, sha256: content.sha256, text: content.text ?? '' };
  }

  private async scan(path: string, maximumBytes: number, captureText: boolean) {
    const approved = await this.workspace.authorizeRead(path);
    const metadata = await stat(approved);
    if (!metadata.isFile())
      throw new PcbError('INVALID_REQUEST', `Resource ${path} is not a regular file.`);
    if (metadata.size > maximumBytes) this.outputLimit(path, maximumBytes);
    const digest = createHash('sha256');
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for await (const value of createReadStream(approved)) {
      const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
      bytes += chunk.byteLength;
      if (bytes > maximumBytes) this.outputLimit(path, maximumBytes);
      digest.update(chunk);
      if (captureText) chunks.push(chunk);
    }
    return {
      bytes,
      sha256: `sha256:${digest.digest('hex')}`,
      ...(captureText ? { text: Buffer.concat(chunks).toString('utf8') } : {}),
    };
  }

  private outputLimit(path: string, maximumBytes: number): never {
    throw new PcbError(
      'OUTPUT_LIMIT_EXCEEDED',
      `Resource ${path} exceeds the ${maximumBytes}-byte limit.`,
    );
  }
}
