import { describe, expect, it } from 'vitest';
import type { SchematicIntent } from '@pcb/contracts';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { SchematicIntentService } from './schematic-intent-service.js';

const asset = (assetId: string) => ({
  assetId,
  revision: '1',
  fingerprint: `sha256:${'a'.repeat(64)}`,
  validationManifestId: `manifest:${assetId}`,
});

const validIntent: SchematicIntent = {
  schemaVersion: '1.0',
  id: 'intent:test',
  title: 'Test schematic intent',
  unallocatedRequirementIds: [],
  sheets: [
    {
      id: 'sheet:root',
      name: 'Root',
      file: 'main.kicad_sch',
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  components: [
    {
      id: 'component:u1',
      reference: 'U1',
      value: 'MCU',
      sheetId: 'sheet:root',
      componentId: 'part:mcu',
      symbol: asset('symbol:mcu'),
      footprint: asset('footprint:mcu'),
      fields: {},
      pins: [
        {
          number: '1',
          name: 'EN',
          requiredNetId: 'net:rst',
          noConnect: false,
        },
      ],
      requirementIds: ['req:reset'],
      evidenceIds: [],
    },
  ],
  nets: [
    {
      id: 'net:rst',
      name: 'RST',
      domain: 'reset',
      required: true,
      requirementIds: ['req:reset'],
      evidenceIds: [],
    },
  ],
  connections: [
    {
      id: 'connection:rst',
      netId: 'net:rst',
      endpoints: [{ componentId: 'component:u1', pinNumber: '1' }],
      requirementIds: ['req:reset'],
      evidenceIds: [],
      rationale: 'Reset net is required.',
    },
  ],
  supportCircuits: [],
  layoutHints: [],
  approvalGates: [],
};

class FakeDocuments implements StructuredDocumentPort {
  constructor(private readonly value: unknown) {}
  load(): Promise<unknown> {
    return Promise.resolve(this.value);
  }
}

describe('SchematicIntentService', () => {
  it('accepts a valid write-side schematic intent', async () => {
    await expect(
      new SchematicIntentService(new FakeDocuments(validIntent)).validate('intent.yaml'),
    ).resolves.toMatchObject({ valid: true, findings: [] });
  });

  it('reports unresolved component assets', async () => {
    const intent = {
      ...validIntent,
      components: [{ ...validIntent.components[0]!, symbol: {}, footprint: {} }],
    };
    const report = await new SchematicIntentService(new FakeDocuments(intent)).validate(
      'intent.yaml',
    );
    expect(report.valid).toBe(false);
    expect(report.findings.map(({ code }) => code)).toEqual([
      'SCH_INTENT_COMPONENT_FOOTPRINT_UNRESOLVED',
      'SCH_INTENT_COMPONENT_SYMBOL_UNRESOLVED',
    ]);
  });

  it('reports invalid endpoint pins and unconnected required nets', async () => {
    const intent = {
      ...validIntent,
      connections: [
        {
          ...validIntent.connections[0]!,
          endpoints: [{ componentId: 'component:u1', pinNumber: '2' }],
        },
      ],
    };
    const report = await new SchematicIntentService(new FakeDocuments(intent)).validate(
      'intent.yaml',
    );
    expect(report.valid).toBe(false);
    expect(report.findings.map(({ code }) => code)).toContain('SCH_INTENT_ENDPOINT_PIN_MISSING');
    expect(report.findings.map(({ code }) => code)).toContain(
      'SCH_INTENT_REQUIRED_PIN_UNCONNECTED',
    );
  });

  it('reports declared support-circuit requirements that are missing from intent', async () => {
    const intent = {
      ...validIntent,
      components: [
        {
          ...validIntent.components[0]!,
          fields: { RequiredSupportCircuits: 'buck-regulator' },
        },
      ],
    };
    const report = await new SchematicIntentService(new FakeDocuments(intent)).validate(
      'intent.yaml',
    );
    expect(report.valid).toBe(false);
    expect(report.findings.map(({ code }) => code)).toContain(
      'SCH_INTENT_REQUIRED_SUPPORT_CIRCUIT_MISSING',
    );
  });

  it('reports duplicate IDs, missing sheets, and unallocated requirements', async () => {
    const intent = {
      ...validIntent,
      unallocatedRequirementIds: ['req:boot'],
      sheets: [{ ...validIntent.sheets[0]!, parentId: 'sheet:missing' }],
      components: [{ ...validIntent.components[0]!, id: 'net:rst', sheetId: 'sheet:missing' }],
    };
    const report = await new SchematicIntentService(new FakeDocuments(intent)).validate(
      'intent.yaml',
    );
    expect(report.valid).toBe(false);
    expect(report.findings.map(({ code }) => code)).toEqual(
      expect.arrayContaining([
        'SCH_INTENT_COMPONENT_SHEET_MISSING',
        'SCH_INTENT_DUPLICATE_ID',
        'SCH_INTENT_REQUIREMENT_UNALLOCATED',
        'SCH_INTENT_SHEET_PARENT_MISSING',
      ]),
    );
  });
});
