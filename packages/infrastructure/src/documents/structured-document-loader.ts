import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { parseDocument } from 'yaml';
import { PcbError, type StructuredDocumentPort } from '@pcb/core';
import type { WorkspaceAuthorizer } from '../workspace/workspace-boundary.js';

export class StructuredDocumentLoader implements StructuredDocumentPort {
  constructor(private readonly workspace: WorkspaceAuthorizer) {}

  async load(path: string): Promise<unknown> {
    const authorized = await this.workspace.authorizeRead(path);
    const content = await readFile(authorized, 'utf8');
    try {
      if (extname(authorized).toLowerCase() === '.json') return JSON.parse(content) as unknown;
      if (!['.yaml', '.yml'].includes(extname(authorized).toLowerCase()))
        throw new PcbError(
          'INVALID_REQUEST',
          'Structured documents must use .json, .yaml, or .yml.',
        );
      const document = parseDocument(content, { prettyErrors: true, uniqueKeys: true });
      if (document.errors.length)
        throw new PcbError(
          'INVALID_REQUEST',
          document.errors.map(({ message }) => message).join('; '),
        );
      return document.toJS() as unknown;
    } catch (error) {
      if (error instanceof PcbError) throw error;
      throw new PcbError(
        'INVALID_REQUEST',
        `Unable to parse ${path}: ${error instanceof Error ? error.message : String(error)}`,
        'Correct the reported JSON/YAML syntax and retry.',
        { cause: error },
      );
    }
  }
}
