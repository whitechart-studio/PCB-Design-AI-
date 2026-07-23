import { describe, expect, it } from 'vitest';
import type {
  CheckReport,
  GeneratedSchematicArtifact,
  SchematicIntent,
  SchematicReadModel,
} from '@pcb/contracts';
import type { AssetWriterPort } from '../ports/asset-writer-port.js';
import type { SchematicRenderExporterPort } from '../ports/schematic-render-exporter-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { GeneratedSchematicValidationService } from './generated-schematic-validation-service.js';
import { SchematicService } from './schematic-service.js';

const point = (x: number, y: number) => ({ x, y, unit: 'mm' as const });
const fingerprint = `sha256:${'a'.repeat(64)}`;

const intent: SchematicIntent = {
  schemaVersion: '1.0',
  id: 'intent:generated-validation',
  title: 'Generated schematic validation',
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
      symbol: asset('symbol:mcu'),
      footprint: asset('footprint:mcu'),
      fields: { MPN: 'TEST-MCU-1' },
      pins: [
        {
          number: '1',
          name: 'RST',
          electricalType: 'input',
          requiredNetId: 'net:rst',
          noConnect: false,
        },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
    {
      id: 'component:r1',
      reference: 'R1',
      value: '10k',
      sheetId: 'sheet:root',
      symbol: asset('symbol:r'),
      footprint: asset('footprint:r'),
      fields: { MPN: 'TEST-R-10K' },
      pins: [
        {
          number: '2',
          name: 'B',
          electricalType: 'passive',
          requiredNetId: 'net:rst',
          noConnect: false,
        },
      ],
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  nets: [
    {
      id: 'net:rst',
      name: 'RST',
      domain: 'reset',
      required: true,
      requirementIds: [],
      evidenceIds: [],
    },
  ],
  connections: [
    {
      id: 'connection:rst',
      netId: 'net:rst',
      endpoints: [
        { componentId: 'component:u1', pinNumber: '1' },
        { componentId: 'component:r1', pinNumber: '2' },
      ],
      requirementIds: [],
      evidenceIds: [],
      rationale: 'RST net must connect MCU reset to the pull-up resistor.',
    },
  ],
  supportCircuits: [],
  layoutHints: [],
  approvalGates: [],
};

describe('GeneratedSchematicValidationService', () => {
  it('creates a validation manifest and review artifact for matching generated schematics', async () => {
    const writer = new MemoryWriter();
    const service = createService(matchingModel(), writer, passedErc(), intent, new FakeRenderer());
    const report = await service.validate('intent.yaml', 'main.kicad_sch', 'artifacts/review');

    expect(report.valid).toBe(true);
    expect(report.validatedAt).toBe('2026-07-13T00:00:00.000Z');
    expect(report.checks).toMatchObject({
      intent: { passed: true, findingCount: 0 },
      netlist: { passed: true, findingCount: 0 },
      erc: { status: 'passed', findingCount: 0 },
      pcbReadiness: { passed: true, findingCount: 0 },
      visualQa: { passed: true, findingCount: 0 },
      productionQuality: { passed: true, threshold: 70 },
    });
    expect(report.checks.productionQuality.overallScore).toBeGreaterThanOrEqual(70);
    expect(report.productionQuality).toMatchObject({
      threshold: 70,
      passed: true,
    });
    expect(report.productionQuality.overallScore).toBeGreaterThanOrEqual(70);
    expect(report.productionQuality.categories.every((category) => category.score >= 70)).toBe(
      true,
    );
    expect(report.productionQuality.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'quality:review-artifacts',
          score: 100,
          passed: true,
        }),
      ]),
    );
    expect(report.pcbReadiness).toMatchObject({
      passed: true,
      findings: [],
      bom: { rowCount: 2, productionQuantity: 2 },
      footprintCoverage: {
        productionComponentCount: 2,
        assignedCount: 2,
        missingCount: 0,
      },
      netlistSummary: { netCount: 1, endpointCount: 2 },
    });
    expect(report.visualQa).toMatchObject({
      passed: true,
      blank: false,
      objectCounts: { sheets: 1, symbols: 2, wires: 1, labels: 1, junctions: 0 },
      sheetBounds: { minXmm: 0, minYmm: 0, maxXmm: 30, maxYmm: 10, widthMm: 30, heightMm: 10 },
      overlapCount: 0,
      unreadableTextCount: 0,
    });
    expect(report.artifacts.map((artifact) => artifact.kind).sort()).toEqual([
      'bom-json',
      'json',
      'kicad-pdf',
      'kicad-svg',
      'manifest',
      'svg',
    ]);
    expect(writer.files.get('artifacts/review/schematic-review.svg')).toContain('Status: PASSED');
    expect(writer.files.get('artifacts/review/schematic-bom.json')).toContain('"references"');
    expect(writer.files.get('artifacts/review/schematic-visual-qa.json')).toContain('"blank"');
    expect(writer.files.get('artifacts/review/validation-manifest.json')).toContain(
      '"schematicFingerprint"',
    );
    expect(writer.files.get('artifacts/review/validation-manifest.json')).toContain(
      '"pcbReadiness"',
    );
    expect(writer.files.get('artifacts/review/validation-manifest.json')).toContain('"visualQa"');
    expect(writer.files.get('artifacts/review/validation-manifest.json')).toContain(
      '"productionQuality"',
    );
    expect(writer.files.get('artifacts/review/validation-manifest.json')).toContain('"kicad-pdf"');
  });

  it('fails when generated netlist endpoints differ from intent', async () => {
    const report = await createService(mismatchedModel(), new MemoryWriter(), passedErc()).validate(
      'intent.yaml',
      'main.kicad_sch',
      'artifacts/review',
    );

    expect(report.valid).toBe(false);
    expect(report.checks.netlist).toMatchObject({ passed: false, findingCount: 1 });
    expect(report.productionQuality.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'quality:netlist',
          passed: false,
        }),
      ]),
    );
    expect(report.findings.map((finding) => finding.code)).toContain(
      'SCH_GENERATED_ENDPOINT_MISSING',
    );
  });

  it('fails when KiCad ERC reports blocking errors', async () => {
    const report = await createService(matchingModel(), new MemoryWriter(), failedErc()).validate(
      'intent.yaml',
      'main.kicad_sch',
      'artifacts/review',
    );

    expect(report.valid).toBe(false);
    expect(report.checks.erc).toMatchObject({ status: 'failed', findingCount: 1 });
    expect(report.productionQuality.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'quality:erc',
          passed: false,
        }),
      ]),
    );
    expect(report.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'ERC_ERC_UNCONNECTED_INPUT',
          severity: 'error',
        }),
      ]),
    );
  });

  it('blocks PCB readiness when production components are missing footprints', async () => {
    const report = await createService(
      matchingModel(),
      new MemoryWriter(),
      passedErc(),
      missingFootprintIntent(),
    ).validate('intent.yaml', 'main.kicad_sch', 'artifacts/review');

    expect(report.valid).toBe(false);
    expect(report.checks.pcbReadiness).toMatchObject({ passed: false, findingCount: 1 });
    expect(report.productionQuality.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'quality:pcb-handoff',
          passed: false,
        }),
      ]),
    );
    expect(report.pcbReadiness.footprintCoverage).toMatchObject({
      productionComponentCount: 2,
      assignedCount: 1,
      missingCount: 1,
    });
    expect(report.pcbReadiness.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'SCH_PCB_FOOTPRINT_MISSING',
          severity: 'error',
        }),
      ]),
    );
    expect(report.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'SCH_PCB_FOOTPRINT_MISSING',
          severity: 'error',
        }),
      ]),
    );
  });

  it('fails visual QA when generated schematic output is blank', async () => {
    const writer = new MemoryWriter();
    const report = await createService(blankModel(), writer, passedErc()).validate(
      'intent.yaml',
      'main.kicad_sch',
      'artifacts/review',
    );

    expect(report.valid).toBe(false);
    expect(report.checks.visualQa).toMatchObject({ passed: false, findingCount: 1 });
    expect(report.productionQuality.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'quality:visual-qa',
          passed: false,
        }),
      ]),
    );
    expect(report.visualQa).toMatchObject({
      passed: false,
      blank: true,
      objectCounts: { sheets: 1, symbols: 0, wires: 0, labels: 0, junctions: 0 },
      sheetBounds: { minXmm: 0, minYmm: 0, maxXmm: 0, maxYmm: 0, widthMm: 0, heightMm: 0 },
    });
    expect(report.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'SCH_VISUAL_QA_BLANK', severity: 'error' }),
      ]),
    );
    expect(writer.files.get('artifacts/review/schematic-visual-qa.json')).toContain(
      'SCH_VISUAL_QA_BLANK',
    );
  });

  it('fails visual QA when generated symbols have no drawn connectivity', async () => {
    const writer = new MemoryWriter();
    const report = await createService(floatingSymbolModel(), writer, passedErc()).validate(
      'intent.yaml',
      'main.kicad_sch',
      'artifacts/review',
    );

    expect(report.valid).toBe(false);
    expect(report.visualQa).toMatchObject({
      passed: false,
      blank: false,
      floatingSymbolCount: 2,
    });
    expect(report.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'SCH_VISUAL_QA_FLOATING_SYMBOL', severity: 'error' }),
      ]),
    );
    expect(writer.files.get('artifacts/review/schematic-visual-qa.json')).toContain(
      '"floatingSymbolCount": 2',
    );
  });

  it('returns a read-only PCB readiness report without writing artifacts', async () => {
    const writer = new MemoryWriter();
    const report = await createService(matchingModel(), writer, passedErc()).inspectPcbReadiness(
      'intent.yaml',
      'main.kicad_sch',
    );

    expect(report.passed).toBe(true);
    expect(report.bom.rows.map((row) => row.references)).toEqual([['R1'], ['U1']]);
    expect(writer.files.size).toBe(0);
  });
});

function createService(
  model: SchematicReadModel,
  writer: MemoryWriter,
  ercReport: CheckReport,
  document: SchematicIntent = intent,
  renderer?: SchematicRenderExporterPort,
) {
  return new GeneratedSchematicValidationService(
    new FakeDocuments(document),
    new SchematicService({ read: () => Promise.resolve(model) }),
    writer,
    { runErc: () => Promise.resolve(ercReport) },
    () => new Date('2026-07-13T00:00:00.000Z'),
    renderer,
  );
}

function matchingModel(): SchematicReadModel {
  return schematicModel(point(30, 10));
}

function mismatchedModel(): SchematicReadModel {
  return schematicModel(point(30, 20));
}

function blankModel(): SchematicReadModel {
  return {
    ...matchingModel(),
    symbols: [],
    wires: [],
    labels: [],
    junctions: [],
  };
}

function floatingSymbolModel(): SchematicReadModel {
  return {
    ...matchingModel(),
    wires: [],
    labels: [],
    junctions: [],
  };
}

function schematicModel(r1Pin: ReturnType<typeof point>): SchematicReadModel {
  return {
    schemaVersion: '1.0',
    sourcePath: 'main.kicad_sch',
    sourceHash: fingerprint,
    kicadVersion: '20250114',
    sheets: [
      {
        id: 'sheet:root',
        name: 'Root',
        file: 'main.kicad_sch',
        source: { path: 'main.kicad_sch', uuid: 'sheet:root' },
      },
    ],
    symbols: [
      {
        id: 'u1',
        reference: 'U1',
        value: 'MCU',
        libraryId: 'Device:MCU',
        position: point(0, 0),
        source: { path: 'main.kicad_sch', uuid: 'u1' },
        pins: [
          {
            number: '1',
            name: 'RST',
            electricalType: 'input',
            position: point(10, 10),
          },
        ],
      },
      {
        id: 'r1',
        reference: 'R1',
        value: '10k',
        libraryId: 'Device:R',
        position: point(0, 0),
        source: { path: 'main.kicad_sch', uuid: 'r1' },
        pins: [
          {
            number: '2',
            name: 'B',
            electricalType: 'passive',
            position: r1Pin,
          },
        ],
      },
    ],
    wires: [
      {
        id: 'wire:rst',
        points: [point(10, 10), point(30, 10)],
        source: { path: 'main.kicad_sch', uuid: 'wire:rst' },
      },
    ],
    labels: [
      {
        id: 'label:rst',
        name: 'RST',
        kind: 'global',
        position: point(10, 10),
        source: { path: 'main.kicad_sch', uuid: 'label:rst' },
      },
    ],
    junctions: [],
    diagnostics: [],
  };
}

function missingFootprintIntent(): SchematicIntent {
  return {
    ...intent,
    components: intent.components.map((component) =>
      component.id === 'component:r1' ? { ...component, footprint: {} } : component,
    ),
  };
}

function passedErc(): CheckReport {
  return {
    kind: 'erc',
    source: 'main.kicad_sch',
    passed: true,
    findings: [],
    generatedAt: '2026-07-13T00:00:00.000Z',
  };
}

function failedErc(): CheckReport {
  return {
    kind: 'erc',
    source: 'main.kicad_sch',
    passed: false,
    findings: [
      {
        id: 'erc:1',
        code: 'ERC_UNCONNECTED_INPUT',
        severity: 'error',
        message: 'Input pin is not driven.',
      },
    ],
    generatedAt: '2026-07-13T00:00:00.000Z',
  };
}

function asset(assetId: string) {
  return {
    assetId,
    revision: '1',
    fingerprint,
    validationManifestId: `manifest:${assetId}`,
  };
}

class FakeDocuments implements StructuredDocumentPort {
  constructor(private readonly value: unknown) {}
  load(): Promise<unknown> {
    return Promise.resolve(this.value);
  }
}

class MemoryWriter implements AssetWriterPort {
  readonly files = new Map<string, string>();
  writeText(path: string, content: string): Promise<void> {
    this.files.set(path, content);
    return Promise.resolve();
  }
}

class FakeRenderer implements SchematicRenderExporterPort {
  exportReviewArtifacts(
    _schematicPath: string,
    outputDirectory: string,
  ): Promise<GeneratedSchematicArtifact[]> {
    return Promise.resolve([
      {
        kind: 'kicad-pdf',
        path: `${outputDirectory}/schematic.pdf`,
        fingerprint,
      },
      {
        kind: 'kicad-svg',
        path: `${outputDirectory}/kicad-svg/main.svg`,
        fingerprint,
      },
    ]);
  }
}
