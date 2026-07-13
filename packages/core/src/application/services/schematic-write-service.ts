import {
  schematicWritePreviewSchema,
  schematicWriteResultSchema,
  type SchematicIntent,
  type SchematicIntentFinding,
  type SchematicWritePreview,
  type SchematicWriteResult,
} from '@pcb/contracts';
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
    const preview = buildWritePreview(intent);
    if (!preview.valid)
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        `Cannot write invalid schematic intent ${intent.id}.`,
        'Run pcb schematic intent validate and resolve blocking findings first.',
      );
    return schematicWriteResultSchema.parse({
      ...(await this.writer.write(intent, outputDirectory)),
      preview,
    });
  }

  async previewKicad(intentPath: string): Promise<SchematicWritePreview> {
    return buildWritePreview(parseSchematicIntent(await this.documents.load(intentPath)));
  }
}

export function buildWritePreview(intent: SchematicIntent): SchematicWritePreview {
  const findings = [...validateSchematicIntent(intent), ...validateWriteStructure(intent)];
  const root = rootSheet(intent);
  return schematicWritePreviewSchema.parse({
    schemaVersion: '1.0',
    intentId: intent.id,
    valid: !findings.some((finding) => finding.severity === 'error'),
    rootSheetId: root.id,
    sheets: intent.sheets
      .map((sheet) => ({
        id: sheet.id,
        name: sheet.name,
        file: sheet.file,
        ...(sheet.parentId ? { parentId: sheet.parentId } : {}),
        componentCount: intent.components.filter((component) => component.sheetId === sheet.id)
          .length,
        childSheetCount: intent.sheets.filter((candidate) => candidate.parentId === sheet.id)
          .length,
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
    componentCount: intent.components.length,
    netCount: intent.nets.length,
    connectionCount: intent.connections.length,
    findings,
  });
}

function validateWriteStructure(intent: SchematicIntent): SchematicIntentFinding[] {
  const findings: SchematicIntentFinding[] = [];
  const roots = intent.sheets.filter((sheet) => !sheet.parentId);
  if (roots.length !== 1)
    add(
      findings,
      'SCH_WRITE_ROOT_SHEET_COUNT',
      'error',
      'intent',
      intent.id,
      `Schematic writer requires exactly one root sheet; found ${roots.length}.`,
      'Provide one sheet without parentId and make all other sheets descendants of it.',
    );
  const files = new Map<string, string>();
  for (const sheet of intent.sheets) {
    const existingSheetId = files.get(sheet.file);
    if (existingSheetId)
      add(
        findings,
        'SCH_WRITE_DUPLICATE_SHEET_FILE',
        'error',
        'sheet',
        sheet.id,
        `Sheet file ${sheet.file} is shared by ${existingSheetId} and ${sheet.id}.`,
        'Use one deterministic KiCad schematic file per sheet.',
      );
    files.set(sheet.file, sheet.id);
  }
  return findings;
}

function rootSheet(intent: SchematicIntent): SchematicIntent['sheets'][number] {
  return intent.sheets.find((sheet) => !sheet.parentId) ?? intent.sheets[0]!;
}

function add(
  findings: SchematicIntentFinding[],
  code: SchematicIntentFinding['code'],
  severity: SchematicIntentFinding['severity'],
  objectType: string,
  objectId: string,
  message: string,
  remediation: string,
): void {
  findings.push({ code, severity, location: { objectType, objectId }, message, remediation });
}
