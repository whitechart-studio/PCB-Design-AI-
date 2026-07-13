import { ZodError } from 'zod';
import {
  manufacturingExportManifestSchema,
  manufacturingExportPolicySchema,
  type ManufacturingExportManifest,
  type ManufacturingExportPolicy,
} from '@pcb/contracts';
import type { BoardReaderPort } from '../ports/board-reader-port.js';
import type { ManufacturingExporterPort } from '../ports/manufacturing-exporter-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

export class ManufacturingExportService {
  public constructor(
    private readonly boards: BoardReaderPort,
    private readonly documents: StructuredDocumentPort,
    private readonly exporter: ManufacturingExporterPort,
  ) {}

  public async export(
    boardPath: string,
    policyPath: string,
    outputDirectory: string,
    schematicPath?: string,
  ): Promise<ManufacturingExportManifest> {
    const [board, policy] = await Promise.all([
      this.boards.read(boardPath),
      this.loadPolicy(policyPath),
    ]);
    const manifest = await this.exporter.exportPackage({
      boardPath,
      ...(schematicPath ? { schematicPath } : {}),
      outputDirectory,
      board,
      policy,
    });
    return manufacturingExportManifestSchema.parse(manifest);
  }

  private async loadPolicy(path: string): Promise<ManufacturingExportPolicy> {
    try {
      return manufacturingExportPolicySchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Manufacturing export policy is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}
