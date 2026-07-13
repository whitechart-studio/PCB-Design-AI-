import { schematicWriteResultSchema, type SchematicWriteResult } from '@pcb/contracts';
import type { SchematicWriterPort } from '../ports/schematic-writer-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';
import { parseSchematicIntent, validateSchematicIntent } from './schematic-intent-service.js';

export class SchematicWriteService {
  constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly writer: SchematicWriterPort,
  ) {}

  async writeKicad(intentPath: string, outputDirectory: string): Promise<SchematicWriteResult> {
    const intent = parseSchematicIntent(await this.documents.load(intentPath));
    const findings = validateSchematicIntent(intent);
    if (findings.some((finding) => finding.severity === 'error'))
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        `Cannot write invalid schematic intent ${intent.id}.`,
        'Run pcb schematic intent validate and resolve blocking findings first.',
      );
    return schematicWriteResultSchema.parse(await this.writer.write(intent, outputDirectory));
  }
}
