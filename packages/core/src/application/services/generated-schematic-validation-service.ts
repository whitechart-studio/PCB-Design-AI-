import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  type CheckReport,
  type GeneratedSchematicBomRow,
  type GeneratedSchematicPcbReadiness,
  type GeneratedSchematicVisualQa,
  generatedSchematicValidationManifestSchema,
  type GeneratedSchematicValidationManifest,
  type NormalizedNetlist,
  professionalSchematicCompileManifestSchema,
  schematicVisualQaReportSchema,
  type ProfessionalSchematicCompileManifest,
  type SchematicIntent,
  type SchematicIntentFinding,
  type SchematicReadModel,
  type SchematicVisualQaReport,
  type SchematicWriteResult,
} from '@pcb/contracts';
import { PcbError } from '../../domain/errors.js';
import type { SchematicArtifactExporterPort } from '../ports/schematic-artifact-exporter-port.js';
import type { AssetWriterPort } from '../ports/asset-writer-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { parseSchematicIntent, validateSchematicIntent } from './schematic-intent-service.js';
import type { SchematicService } from './schematic-service.js';

type ErcRunner = {
  runErc(path: string, failOn?: 'error' | 'warning' | 'never'): Promise<CheckReport>;
};

export class GeneratedSchematicValidationService {
  constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly schematicService: SchematicService,
    private readonly writer: AssetWriterPort,
    private readonly ercRunner?: ErcRunner,
    private readonly clock: () => Date = () => new Date(),
    private readonly artifactExporter?: SchematicArtifactExporterPort,
  ) {}

  async exportVisualQa(
    schematicPath: string,
    outputDirectory: string,
  ): Promise<SchematicVisualQaReport> {
    if (!this.artifactExporter)
      throw new PcbError(
        'CAPABILITY_UNAVAILABLE',
        'Schematic export and visual QA are not configured.',
        'Configure the pinned KiCad runtime and Poppler pdftoppm exporter.',
      );
    const model = await this.schematicService.inspect(schematicPath);
    const evidence = await this.artifactExporter.export(schematicPath, outputDirectory);
    const blankArtifacts = evidence.artifacts.filter(
      (artifact) =>
        artifact.bytes < 1024 || (artifact.kind === 'svg' && (artifact.pathCount ?? 0) < 10),
    );
    const diagonalWireCount = model.wires.filter((wire) =>
      wire.points.slice(1).some((point, index) => {
        const previous = wire.points[index]!;
        return previous.x !== point.x && previous.y !== point.y;
      }),
    ).length;
    const symbolLabelOverlapCount = model.labels.filter((label) =>
      model.symbols.some(
        (symbol) =>
          symbol.source.path === label.source.path &&
          Math.abs(symbol.position.x - label.position.x) < 4 &&
          Math.abs(symbol.position.y - label.position.y) < 4,
      ),
    ).length;
    const unreadableTextCount = evidence.artifacts.reduce(
      (count, artifact) => count + (artifact.unreadableTextCount ?? 0),
      0,
    );
    const findings: SchematicVisualQaReport['findings'] = [];
    for (const kind of ['pdf', 'svg', 'png'] as const)
      if (!evidence.artifacts.some((artifact) => artifact.kind === kind))
        findings.push({
          code: 'SCH_VISUAL_ARTIFACT_MISSING',
          severity: 'error',
          message: `Schematic export did not produce a ${kind.toUpperCase()} artifact.`,
          remediation: 'Use the pinned KiCad and Poppler export runtime and retry.',
        });
    for (const artifact of blankArtifacts)
      findings.push({
        code: 'SCH_VISUAL_ARTIFACT_BLANK',
        severity: 'error',
        artifactPath: artifact.path,
        message: `${artifact.kind.toUpperCase()} artifact is blank or structurally empty.`,
        remediation: 'Inspect KiCad export logs and generated schematic sheet geometry.',
      });
    if (diagonalWireCount > 0)
      findings.push({
        code: 'SCH_VISUAL_DIAGONAL_WIRE',
        severity: 'error',
        message: `${diagonalWireCount} wire(s) contain non-orthogonal segments.`,
        remediation: 'Route schematic wires using horizontal and vertical grid segments.',
      });
    if (unreadableTextCount > 0)
      findings.push({
        code: 'SCH_VISUAL_UNREADABLE_TEXT',
        severity: 'error',
        message: `${unreadableTextCount} rendered text element(s) are below the visual threshold.`,
        remediation: 'Increase annotation size before publishing the schematic.',
      });
    if (symbolLabelOverlapCount > 0)
      findings.push({
        code: 'SCH_VISUAL_SYMBOL_LABEL_OVERLAP',
        severity: 'error',
        message: `${symbolLabelOverlapCount} label(s) overlap component body clearance.`,
        remediation: 'Move labels outside component body clearance and regenerate.',
      });
    return schematicVisualQaReportSchema.parse({
      schemaVersion: '1.0',
      sourcePath: model.sourcePath,
      sourceHash: model.sourceHash,
      kicadVersion: evidence.kicadVersion,
      valid: !findings.some((finding) => finding.severity === 'error'),
      metrics: {
        sheetCount: model.sheets.length,
        pdfCount: evidence.artifacts.filter((artifact) => artifact.kind === 'pdf').length,
        svgCount: evidence.artifacts.filter((artifact) => artifact.kind === 'svg').length,
        pngCount: evidence.artifacts.filter((artifact) => artifact.kind === 'png').length,
        blankArtifactCount: blankArtifacts.length,
        diagonalWireCount,
        unreadableTextCount,
        overlapCount: symbolLabelOverlapCount,
        symbolLabelOverlapCount,
        junctionCount: model.junctions.length,
        sheetBounds: evidence.artifacts
          .filter(
            (artifact) =>
              artifact.kind === 'svg' &&
              artifact.page !== undefined &&
              artifact.width !== undefined &&
              artifact.height !== undefined,
          )
          .map((artifact) => ({
            page: artifact.page!,
            width: artifact.width!,
            height: artifact.height!,
            unit: 'mm' as const,
          })),
      },
      artifacts: evidence.artifacts,
      findings,
    });
  }

  async compile(
    intentPath: string,
    write: SchematicWriteResult,
    artifactsDirectory: string,
  ): Promise<ProfessionalSchematicCompileManifest> {
    const visualQa = await this.exportVisualQa(write.rootPath, join(artifactsDirectory, 'exports'));
    const validation = await this.validate(intentPath, write.rootPath, artifactsDirectory);
    const manifestPath = join(artifactsDirectory, 'professional-compile-manifest.json');
    const evidence = {
      schemaVersion: '1.0',
      valid: visualQa.valid && validation.valid,
      write,
      visualQa,
      validation,
    } as const;
    const manifestFingerprint = fingerprint(stableJson(evidence));
    const manifest = professionalSchematicCompileManifestSchema.parse({
      ...evidence,
      manifestPath,
      manifestFingerprint,
    });
    await this.writer.writeText(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    return manifest;
  }

  async validate(
    intentPath: string,
    schematicPath: string,
    artifactsDirectory: string,
  ): Promise<GeneratedSchematicValidationManifest> {
    const intent = parseSchematicIntent(await this.documents.load(intentPath));
    const intentFindings = validateSchematicIntent(intent);
    const model = await this.schematicService.inspect(schematicPath);
    const netlist = await this.schematicService.netlist(schematicPath);
    const netlistFindings = compareIntentToNetlist(intent, netlist);
    const { readiness, findings: readinessFindings } = buildPcbReadiness(intent, netlist);
    const { visualQa, findings: visualFindings } = buildVisualQa(intent, model);
    const ercReport = this.ercRunner
      ? await this.ercRunner.runErc(schematicPath, 'error')
      : undefined;
    const ercFindings = ercReport ? mapErcFindings(ercReport) : [];
    const findings = [
      ...intentFindings,
      ...netlistFindings,
      ...ercFindings,
      ...readinessFindings,
      ...visualFindings,
    ].sort((left, right) =>
      `${left.code}:${left.location.objectType}:${left.location.objectId ?? ''}`.localeCompare(
        `${right.code}:${right.location.objectType}:${right.location.objectId ?? ''}`,
      ),
    );
    const manifestPath = join(artifactsDirectory, 'validation-manifest.json');
    const svgPath = join(artifactsDirectory, 'schematic-review.svg');
    const bomPath = join(artifactsDirectory, 'schematic-bom.json');
    const visualQaPath = join(artifactsDirectory, 'schematic-visual-qa.json');
    const validatedAt = this.clock().toISOString();
    const valid =
      readiness.passed &&
      visualQa.passed &&
      !findings.some((finding) => finding.severity === 'error') &&
      (ercReport?.passed ?? true);
    const svg = renderReviewSvg(intent, schematicPath, valid, findings);
    const bomJson = `${JSON.stringify(readiness.bom, null, 2)}\n`;
    const visualQaJson = `${JSON.stringify(visualQa, null, 2)}\n`;
    await this.writer.writeText(svgPath, svg);
    await this.writer.writeText(bomPath, bomJson);
    await this.writer.writeText(visualQaPath, visualQaJson);
    const manifestWithoutArtifacts = {
      schemaVersion: '1.0' as const,
      intentId: intent.id,
      valid,
      intentFingerprint: fingerprint(stableJson(intent)),
      schematicPath,
      schematicFingerprint: model.sourceHash,
      kicadVersion: model.kicadVersion,
      validatedAt,
      checks: {
        intent: {
          passed: !intentFindings.some((finding) => finding.severity === 'error'),
          findingCount: intentFindings.length,
        },
        netlist: {
          passed: !netlistFindings.some((finding) => finding.severity === 'error'),
          findingCount: netlistFindings.length,
        },
        erc: {
          status: ercReport
            ? ercReport.passed
              ? ('passed' as const)
              : ('failed' as const)
            : ('not-run' as const),
          findingCount: ercReport?.findings.length ?? 0,
        },
        pcbReadiness: {
          passed: readiness.passed,
          findingCount: readiness.findingCount,
        },
        visualQa: {
          passed: visualQa.passed,
          findingCount: visualQa.findingCount,
        },
        artifacts: { passed: true, paths: [svgPath, bomPath, visualQaPath] },
      },
      pcbReadiness: readiness,
      visualQa,
      findings,
      artifacts: [
        { kind: 'svg' as const, path: svgPath, fingerprint: fingerprint(svg) },
        { kind: 'bom-json' as const, path: bomPath, fingerprint: fingerprint(bomJson) },
        { kind: 'json' as const, path: visualQaPath, fingerprint: fingerprint(visualQaJson) },
      ],
    };
    const manifestJson = `${JSON.stringify(manifestWithoutArtifacts, null, 2)}\n`;
    await this.writer.writeText(manifestPath, manifestJson);
    return generatedSchematicValidationManifestSchema.parse({
      ...manifestWithoutArtifacts,
      artifacts: [
        ...manifestWithoutArtifacts.artifacts,
        { kind: 'manifest', path: manifestPath, fingerprint: fingerprint(manifestJson) },
      ],
    });
  }

  async readManifest(path: string): Promise<GeneratedSchematicValidationManifest> {
    return generatedSchematicValidationManifestSchema.parse(await this.documents.load(path));
  }

  async inspectPcbReadiness(
    intentPath: string,
    schematicPath: string,
  ): Promise<GeneratedSchematicPcbReadiness> {
    const intent = parseSchematicIntent(await this.documents.load(intentPath));
    const netlist = await this.schematicService.netlist(schematicPath);
    return buildPcbReadiness(intent, netlist).readiness;
  }
}

function buildVisualQa(
  intent: SchematicIntent,
  model: SchematicReadModel,
): { visualQa: GeneratedSchematicVisualQa; findings: SchematicIntentFinding[] } {
  const findings: SchematicIntentFinding[] = [];
  const objectCounts = {
    sheets: model.sheets.length,
    symbols: model.symbols.length,
    wires: model.wires.length,
    labels: model.labels.length,
    junctions: model.junctions.length,
  };
  const blank =
    objectCounts.symbols + objectCounts.wires + objectCounts.labels + objectCounts.junctions === 0;
  if (blank)
    add(
      findings,
      'SCH_VISUAL_QA_BLANK',
      'error',
      'schematic',
      intent.id,
      'Generated schematic visual model is blank.',
      'Regenerate the schematic and verify KiCad can load and render symbols, wires, and labels.',
    );
  const unreadableTextCount =
    model.labels.filter((label) => label.name.trim().length === 0).length +
    model.symbols.filter((symbol) => symbol.reference.trim().length === 0).length;
  if (unreadableTextCount > 0)
    add(
      findings,
      'SCH_VISUAL_QA_UNREADABLE_TEXT',
      'warning',
      'schematic',
      intent.id,
      `Generated schematic has ${unreadableTextCount} unreadable text item(s).`,
      'Regenerate with non-empty references and labels before release export.',
    );
  const overlapCount = countLabelOverlaps(model);
  if (overlapCount > 0)
    add(
      findings,
      'SCH_VISUAL_QA_LABEL_OVERLAP',
      'warning',
      'schematic',
      intent.id,
      `Generated schematic has ${overlapCount} overlapping label position(s).`,
      'Adjust placement or label routing so labels do not occupy the same coordinate.',
    );
  const visualQa = {
    schemaVersion: '1.0' as const,
    intentId: intent.id,
    passed: !findings.some((finding) => finding.severity === 'error'),
    findingCount: findings.length,
    findings,
    blank,
    objectCounts,
    sheetBounds: visualBounds(model),
    overlapCount,
    unreadableTextCount,
  };
  return { visualQa, findings };
}

function buildPcbReadiness(
  intent: SchematicIntent,
  netlist: NormalizedNetlist,
): { readiness: GeneratedSchematicPcbReadiness; findings: SchematicIntentFinding[] } {
  const findings: SchematicIntentFinding[] = [];
  const bomRows = buildBomRows(intent);
  let productionComponentCount = 0;
  let assignedCount = 0;
  let missingCount = 0;
  let placeholderCount = 0;
  for (const component of intent.components) {
    const state = componentBomState(component.fields);
    if (state.dnp || state.excludedFromBom) continue;
    productionComponentCount += 1;
    const footprintAssetId = component.footprint.assetId?.trim();
    if (!footprintAssetId) {
      missingCount += 1;
      add(
        findings,
        'SCH_PCB_FOOTPRINT_MISSING',
        'error',
        'component',
        component.id,
        `${component.reference} is missing a footprint assignment for PCB handoff.`,
        'Assign a governed KiCad footprint asset before PCB generation.',
      );
      continue;
    }
    if (isPlaceholder(footprintAssetId)) {
      placeholderCount += 1;
      add(
        findings,
        'SCH_PCB_FOOTPRINT_PLACEHOLDER',
        'error',
        'component',
        component.id,
        `${component.reference} uses placeholder footprint ${footprintAssetId}.`,
        'Replace the placeholder with an approved package-specific footprint.',
      );
      continue;
    }
    assignedCount += 1;
  }
  for (const row of bomRows) {
    if (!row.dnp && !row.excludedFromBom && !row.manufacturerPartNumber)
      add(
        findings,
        'SCH_PCB_MPN_MISSING',
        'warning',
        'component',
        firstComponentId(row),
        `BOM row ${row.references.join(', ')} has no manufacturer part number.`,
        'Add an MPN/manufacturer part number field or mark the row DNP/excluded if it is not purchased.',
      );
  }
  const endpointCount = netlist.nets.reduce((count, net) => count + net.endpoints.length, 0);
  const readiness = {
    schemaVersion: '1.0' as const,
    intentId: intent.id,
    passed: !findings.some((finding) => finding.severity === 'error'),
    findingCount: findings.length,
    findings,
    bom: {
      rowCount: bomRows.length,
      productionQuantity: bomRows
        .filter((row) => !row.dnp && !row.excludedFromBom)
        .reduce((count, row) => count + row.quantity, 0),
      dnpQuantity: bomRows.filter((row) => row.dnp).reduce((count, row) => count + row.quantity, 0),
      excludedQuantity: bomRows
        .filter((row) => row.excludedFromBom)
        .reduce((count, row) => count + row.quantity, 0),
      rows: bomRows,
    },
    footprintCoverage: {
      productionComponentCount,
      assignedCount,
      missingCount,
      placeholderCount,
    },
    netlistSummary: {
      netCount: netlist.nets.length,
      endpointCount,
      unconnectedPinCount: netlist.unconnectedPins.length,
      diagnosticCount: netlist.diagnostics.length,
    },
  };
  return { readiness, findings };
}

function visualBounds(model: SchematicReadModel): GeneratedSchematicVisualQa['sheetBounds'] {
  const points = [
    ...model.symbols.map((symbol) => symbol.position),
    ...model.symbols.flatMap((symbol) =>
      symbol.pins.flatMap((pin) => (pin.position ? [pin.position] : [])),
    ),
    ...model.wires.flatMap((wire) => wire.points),
    ...model.labels.map((label) => label.position),
    ...model.junctions.map((junction) => junction.position),
  ];
  if (points.length === 0)
    return { minXmm: 0, minYmm: 0, maxXmm: 0, maxYmm: 0, widthMm: 0, heightMm: 0 };
  const minXmm = Math.min(...points.map((point) => point.x));
  const minYmm = Math.min(...points.map((point) => point.y));
  const maxXmm = Math.max(...points.map((point) => point.x));
  const maxYmm = Math.max(...points.map((point) => point.y));
  return {
    minXmm,
    minYmm,
    maxXmm,
    maxYmm,
    widthMm: maxXmm - minXmm,
    heightMm: maxYmm - minYmm,
  };
}

function countLabelOverlaps(model: SchematicReadModel): number {
  const positions = new Map<string, number>();
  for (const label of model.labels) {
    const key = `${label.source.path}:${label.position.x}:${label.position.y}`;
    positions.set(key, (positions.get(key) ?? 0) + 1);
  }
  return [...positions.values()].filter((count) => count > 1).length;
}

function buildBomRows(intent: SchematicIntent): GeneratedSchematicBomRow[] {
  const rows = new Map<string, GeneratedSchematicBomRow>();
  for (const component of [...intent.components].sort((left, right) =>
    left.reference.localeCompare(right.reference),
  )) {
    const state = componentBomState(component.fields);
    const manufacturerPartNumber = readField(component.fields, [
      'manufacturerPartNumber',
      'manufacturer_part_number',
      'mfrPartNumber',
      'mpn',
      'MPN',
      'Manufacturer Part Number',
    ]);
    const row = {
      value: component.value,
      symbolAssetId: component.symbol.assetId,
      footprintAssetId: component.footprint.assetId,
      manufacturerPartNumber,
      dnp: state.dnp,
      excludedFromBom: state.excludedFromBom,
    };
    const key = stableJson(row);
    const existing = rows.get(key);
    if (existing) {
      existing.references.push(component.reference);
      existing.componentIds.push(component.id);
      existing.quantity += 1;
      continue;
    }
    rows.set(key, {
      references: [component.reference],
      componentIds: [component.id],
      quantity: 1,
      ...row,
    });
  }
  return [...rows.values()].sort((left, right) =>
    firstReference(left).localeCompare(firstReference(right)),
  );
}

function firstComponentId(row: GeneratedSchematicBomRow): string {
  return row.componentIds[0] ?? 'component:unknown';
}

function firstReference(row: GeneratedSchematicBomRow): string {
  return row.references[0] ?? '';
}

function componentBomState(fields: Record<string, string>): {
  dnp: boolean;
  excludedFromBom: boolean;
} {
  const dnp = readBooleanField(fields, ['dnp', 'DNP', 'doNotPopulate', 'Do Not Populate']);
  const excludedFromBom = readBooleanField(fields, [
    'excludeFromBom',
    'excludedFromBom',
    'Exclude From BOM',
    'BOM Exclude',
  ]);
  return { dnp, excludedFromBom };
}

function readField(fields: Record<string, string>, names: string[]): string | undefined {
  const entries = Object.entries(fields);
  for (const name of names) {
    const match = entries.find(([key]) => key.toLowerCase() === name.toLowerCase());
    const value = match?.[1]?.trim();
    if (value) return value;
  }
  return undefined;
}

function readBooleanField(fields: Record<string, string>, names: string[]): boolean {
  const value = readField(fields, names);
  return value
    ? ['1', 'true', 'yes', 'y', 'dnp', 'exclude', 'excluded'].includes(value.toLowerCase())
    : false;
}

function isPlaceholder(value: string): boolean {
  return /(^|[:/_-])(placeholder|tbd|todo|example|mock|template)([:/_-]|$)/i.test(value);
}

function compareIntentToNetlist(
  intent: SchematicIntent,
  netlist: NormalizedNetlist,
): SchematicIntentFinding[] {
  const findings: SchematicIntentFinding[] = [];
  const components = new Map(intent.components.map((component) => [component.id, component]));
  const netsByName = new Map(netlist.nets.map((net) => [net.name, net]));
  const intentNets = new Map(intent.nets.map((net) => [net.id, net]));
  for (const connection of intent.connections) {
    const intentNet = intentNets.get(connection.netId);
    if (!intentNet) continue;
    const generatedNet = netsByName.get(intentNet.name);
    if (!generatedNet) {
      add(
        findings,
        'SCH_GENERATED_NET_MISSING',
        'error',
        'connection',
        connection.id,
        `Generated schematic is missing net ${intentNet.name}.`,
        'Regenerate the schematic or correct the intent net name.',
      );
      continue;
    }
    for (const endpoint of connection.endpoints) {
      const component = components.get(endpoint.componentId);
      if (!component) continue;
      const matched = generatedNet.endpoints.some(
        (candidate) =>
          candidate.reference === component.reference && candidate.pinNumber === endpoint.pinNumber,
      );
      if (!matched)
        add(
          findings,
          'SCH_GENERATED_ENDPOINT_MISSING',
          'error',
          'connection',
          connection.id,
          `Generated net ${intentNet.name} is missing ${component.reference}.${endpoint.pinNumber}.`,
          'Regenerate the schematic or inspect the generated KiCad connectivity.',
        );
    }
  }
  return findings;
}

function mapErcFindings(report: CheckReport): SchematicIntentFinding[] {
  return report.findings.map((finding, index) => ({
    code: `ERC_${finding.code}`,
    severity: finding.severity,
    location: {
      objectType: 'erc',
      objectId: finding.id ?? finding.objects?.[0]?.uuid ?? `${report.source}#${index + 1}`,
    },
    message: finding.message,
    remediation: finding.remediation ?? 'Resolve the KiCad ERC finding before PCB generation.',
  }));
}

function renderReviewSvg(
  intent: SchematicIntent,
  schematicPath: string,
  valid: boolean,
  findings: SchematicIntentFinding[],
): string {
  const status = valid ? 'PASSED' : 'FAILED';
  const lines = [
    `Intent: ${intent.id}`,
    `Schematic: ${schematicPath}`,
    `Status: ${status}`,
    `Findings: ${findings.length}`,
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="220" viewBox="0 0 900 220">
  <rect width="900" height="220" fill="#ffffff"/>
  <rect x="24" y="24" width="852" height="172" fill="${valid ? '#e8f5ee' : '#fdeceb'}" stroke="${valid ? '#2e7d4f' : '#b3261e'}"/>
  ${lines
    .map(
      (line, index) =>
        `<text x="48" y="${62 + index * 32}" font-family="Arial, sans-serif" font-size="20" fill="#1f2328">${escapeXml(line)}</text>`,
    )
    .join('\n  ')}
</svg>
`;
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
  findings.push({
    code,
    severity,
    location: { objectType, objectId },
    message,
    remediation,
  });
}

function stableJson(value: unknown): string {
  return JSON.stringify(sortObject(value));
}

function sortObject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortObject);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, sortObject(item)]),
    );
  return value;
}

function fingerprint(value: string): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(value).digest('hex')}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
