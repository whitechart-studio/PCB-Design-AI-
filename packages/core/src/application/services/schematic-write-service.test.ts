import { describe, expect, it } from 'vitest';
import type { SchematicIntent, SchematicWriteResult } from '@pcb/contracts';
import type { SchematicWriterPort } from '../ports/schematic-writer-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { SchematicWriteService } from './schematic-write-service.js';

const fingerprint = `sha256:${'a'.repeat(64)}`;

const intent: SchematicIntent = {
  schemaVersion: '1.0',
  id: 'intent:write-service',
  title: 'Write service',
  unallocatedRequirementIds: [],
  sheets: [
    { id: 'sheet:root', name: 'Root', file: 'main.kicad_sch', requirementIds: [], evidenceIds: [] },
    {
      id: 'sheet:power',
      name: 'Power',
      file: 'power.kicad_sch',
      parentId: 'sheet:root',
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  components: [
    {
      id: 'component:u1',
      reference: 'U1',
      value: 'MCU',
      sheetId: 'sheet:power',
      symbol: asset('symbol:mcu'),
      footprint: asset('footprint:mcu'),
      fields: {},
      pins: [{ number: '1', name: 'VIN', requiredNetId: 'net:vin', noConnect: false }],
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  nets: [
    {
      id: 'net:vin',
      name: 'VIN',
      domain: 'power',
      required: true,
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  connections: [
    {
      id: 'connection:vin',
      netId: 'net:vin',
      endpoints: [{ componentId: 'component:u1', pinNumber: '1' }],
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  supportCircuits: [],
  layoutHints: [],
  approvalGates: [],
};

describe('SchematicWriteService', () => {
  it('previews the deterministic KiCad write plan without writing files', async () => {
    const writer = new FakeWriter();
    const preview = await new SchematicWriteService(new FakeDocuments(intent), writer).previewKicad(
      'intent.yaml',
    );
    expect(preview).toMatchObject({
      valid: true,
      rootSheetId: 'sheet:root',
      componentCount: 1,
      netCount: 1,
      connectionCount: 1,
    });
    expect(preview.sheets).toEqual([
      {
        id: 'sheet:power',
        name: 'Power',
        file: 'power.kicad_sch',
        parentId: 'sheet:root',
        componentCount: 1,
        childSheetCount: 0,
      },
      {
        id: 'sheet:root',
        name: 'Root',
        file: 'main.kicad_sch',
        componentCount: 0,
        childSheetCount: 1,
      },
    ]);
    expect(writer.writes).toBe(0);
  });

  it('attaches the preview to write results and refuses invalid structure before writing', async () => {
    const writer = new FakeWriter();
    const result = await new SchematicWriteService(new FakeDocuments(intent), writer).writeKicad(
      'intent.yaml',
      'out',
    );
    expect(result.preview?.valid).toBe(true);
    expect(writer.writes).toBe(1);

    const invalid = {
      ...intent,
      sheets: [
        ...intent.sheets,
        {
          id: 'sheet:duplicate-file',
          name: 'Duplicate',
          file: 'power.kicad_sch',
          parentId: 'sheet:root',
          requirementIds: [],
          evidenceIds: [],
        },
      ],
    };
    const invalidWriter = new FakeWriter();
    await expect(
      new SchematicWriteService(new FakeDocuments(invalid), invalidWriter).writeKicad(
        'intent.yaml',
        'out',
      ),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
    expect(invalidWriter.writes).toBe(0);
  });
});

function asset(assetId: string) {
  return { assetId, revision: '1', fingerprint, validationManifestId: `manifest:${assetId}` };
}

class FakeDocuments implements StructuredDocumentPort {
  constructor(private readonly value: unknown) {}
  load(): Promise<unknown> {
    return Promise.resolve(this.value);
  }
}

class FakeWriter implements SchematicWriterPort {
  writes = 0;
  write(intentValue: SchematicIntent, outputDirectory: string): Promise<SchematicWriteResult> {
    this.writes += 1;
    return Promise.resolve({
      schemaVersion: '1.0',
      intentId: intentValue.id,
      rootPath: `${outputDirectory}/main.kicad_sch`,
      writtenFiles: [`${outputDirectory}/main.kicad_sch`],
      deterministic: true,
    });
  }
}
