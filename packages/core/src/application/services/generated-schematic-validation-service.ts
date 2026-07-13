import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  type CheckReport,
  generatedSchematicValidationManifestSchema,
  type GeneratedSchematicValidationManifest,
  type NormalizedNetlist,
  type SchematicIntent,
  type SchematicIntentFinding,
} from '@pcb/contracts';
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
  ) {}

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
    const ercReport = this.ercRunner
      ? await this.ercRunner.runErc(schematicPath, 'error')
      : undefined;
    const ercFindings = ercReport ? mapErcFindings(ercReport) : [];
    const findings = [...intentFindings, ...netlistFindings, ...ercFindings].sort((left, right) =>
      `${left.code}:${left.location.objectType}:${left.location.objectId ?? ''}`.localeCompare(
        `${right.code}:${right.location.objectType}:${right.location.objectId ?? ''}`,
      ),
    );
    const manifestPath = join(artifactsDirectory, 'validation-manifest.json');
    const svgPath = join(artifactsDirectory, 'schematic-review.svg');
    const validatedAt = this.clock().toISOString();
    const valid =
      !findings.some((finding) => finding.severity === 'error') && (ercReport?.passed ?? true);
    const svg = renderReviewSvg(intent, schematicPath, valid, findings);
    await this.writer.writeText(svgPath, svg);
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
        artifacts: { passed: true, paths: [svgPath] },
      },
      findings,
      artifacts: [{ kind: 'svg' as const, path: svgPath, fingerprint: fingerprint(svg) }],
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
