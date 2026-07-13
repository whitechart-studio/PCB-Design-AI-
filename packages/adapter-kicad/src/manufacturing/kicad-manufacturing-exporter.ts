import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative } from 'node:path';
import type { ManufacturingArtifactKind, ManufacturingExportManifest } from '@pcb/contracts';
import {
  PcbError,
  type ManufacturingExporterPort,
  type ManufacturingExportRequest,
} from '@pcb/core';
import type { ProcessRunner, WorkspaceAuthorizer } from '@pcb/infrastructure';

type Artifact = ManufacturingExportManifest['artifacts'][number];
type Finding = ManufacturingExportManifest['findings'][number];

export class KicadManufacturingExporter implements ManufacturingExporterPort {
  private readonly executable: string;

  public constructor(
    private readonly runner: ProcessRunner,
    private readonly workspace: WorkspaceAuthorizer,
    options: { executable?: string } = {},
  ) {
    this.executable = options.executable ?? process.env['KICAD_CLI'] ?? 'kicad-cli';
  }

  public async exportPackage(
    request: ManufacturingExportRequest,
  ): Promise<ManufacturingExportManifest> {
    const boardPath = await this.workspace.authorizeRead(request.boardPath);
    const schematicPath = request.schematicPath
      ? await this.workspace.authorizeRead(request.schematicPath)
      : undefined;
    const output = await this.workspace.authorizeWrite(request.outputDirectory);
    if (request.policy.requiredArtifacts.includes('schematic-pdf') && schematicPath === undefined)
      throw new PcbError(
        'INVALID_REQUEST',
        'The export policy requires schematic-pdf but no schematic path was provided.',
      );
    const stage = await this.workspace.authorizeWrite(
      join(dirname(output), `.${basename(output)}.staging-${randomUUID()}`),
    );
    const backup = await this.workspace.authorizeWrite(
      join(dirname(output), `.${basename(output)}.backup-${randomUUID()}`),
    );
    let movedExisting = false;
    let committed = false;
    try {
      await mkdir(stage, { recursive: true });
      const version = await this.run(['version']);
      const findings = procurementFindings(request);
      await this.exportNative(request, boardPath, schematicPath, stage);
      await this.writeNormalizedArtifacts(request, stage);
      await normalizeVolatileMetadata(stage);
      const artifacts = await collectArtifacts(stage, request.policy.requiredArtifacts);
      verifyRequired(request, artifacts);
      const base = {
        schemaVersion: '1.0' as const,
        policy: request.policy.name,
        source: {
          boardPath: request.boardPath,
          boardHash: request.board.sourceHash,
          ...(request.schematicPath && schematicPath
            ? {
                schematicPath: request.schematicPath,
                schematicHash: `sha256:${hash(await readFile(schematicPath))}`,
              }
            : {}),
        },
        tool: { name: 'kicad-cli' as const, version: version.stdout.trim() },
        settings: {
          units: 'mm' as const,
          zeroSuppression: 'decimal' as const,
          gerberLayers: [...request.policy.gerber.layers],
          volatileMetadata: 'canonical-epoch' as const,
        },
        outputDirectory: request.outputDirectory,
        artifacts,
        findings,
        passed: !findings.some((finding) => finding.severity === 'error'),
      };
      const manifest: ManufacturingExportManifest = {
        ...base,
        manifestHash: `sha256:${hash(canonical(base))}`,
      };
      await writeFile(join(stage, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
      if (await exists(output)) {
        await rename(output, backup);
        movedExisting = true;
      }
      await rename(stage, output);
      committed = true;
      if (movedExisting) await rm(backup, { recursive: true, force: true });
      return manifest;
    } catch (error) {
      if (movedExisting && !(await exists(output)) && (await exists(backup)))
        await rename(backup, output);
      throw error;
    } finally {
      if (!committed) await rm(stage, { recursive: true, force: true });
      if (committed || !movedExisting) await rm(backup, { recursive: true, force: true });
    }
  }

  private async exportNative(
    request: ManufacturingExportRequest,
    board: string,
    schematic: string | undefined,
    stage: string,
  ): Promise<void> {
    const required = new Set(request.policy.requiredArtifacts);
    if (required.has('gerber')) {
      const directory = join(stage, 'gerbers');
      await mkdir(directory, { recursive: true });
      await this.run([
        'pcb',
        'export',
        'gerbers',
        '--output',
        directory,
        '--layers',
        request.policy.gerber.layers.join(','),
        ...(!request.policy.gerber.useProtelExtensions ? ['--no-protel-ext'] : []),
        board,
      ]);
    }
    if (required.has('drill')) {
      const path = join(stage, 'drill');
      await mkdir(path, { recursive: true });
      await this.run([
        'pcb',
        'export',
        'drill',
        '--output',
        path,
        '--format',
        'excellon',
        '--excellon-units',
        'mm',
        '--excellon-zeros-format',
        'decimal',
        board,
      ]);
    }
    if (required.has('fabrication-pdf')) {
      const path = join(stage, 'documents', 'fabrication.pdf');
      await mkdir(dirname(path), { recursive: true });
      await this.run([
        'pcb',
        'export',
        'pdf',
        '--output',
        path,
        '--layers',
        'Edge.Cuts,F.Fab,B.Fab',
        '--mode-single',
        board,
      ]);
    }
    if (required.has('assembly-svg')) {
      const path = join(stage, 'documents', 'assembly.svg');
      await mkdir(dirname(path), { recursive: true });
      await this.run([
        'pcb',
        'export',
        'svg',
        '--output',
        path,
        '--layers',
        'F.Fab,B.Fab,Edge.Cuts',
        '--mode-single',
        board,
      ]);
    }
    if (required.has('step')) {
      const path = join(stage, 'models', 'board.step');
      await mkdir(dirname(path), { recursive: true });
      await this.run([
        'pcb',
        'export',
        'step',
        '--output',
        path,
        '--force',
        '--subst-models',
        board,
      ]);
    }
    if (required.has('schematic-pdf')) {
      const path = join(stage, 'documents', 'schematic.pdf');
      await mkdir(dirname(path), { recursive: true });
      await this.run(['sch', 'export', 'pdf', '--output', path, schematic!]);
    }
  }

  private async writeNormalizedArtifacts(
    request: ManufacturingExportRequest,
    stage: string,
  ): Promise<void> {
    const required = new Set(request.policy.requiredArtifacts);
    if (required.has('bom'))
      await writeFile(join(stage, 'bom.csv'), bomCsv(request), { encoding: 'utf8' });
    if (required.has('placement'))
      await writeFile(join(stage, 'placement.csv'), placementCsv(request), { encoding: 'utf8' });
    if (required.has('stackup-notes'))
      await writeFile(join(stage, 'stackup.md'), stackupNotes(request), { encoding: 'utf8' });
    if (required.has('impedance-notes'))
      await writeFile(join(stage, 'impedance.md'), impedanceNotes(request), { encoding: 'utf8' });
    if (required.has('test-points'))
      await writeFile(join(stage, 'test-points.json'), testPointReport(request), {
        encoding: 'utf8',
      });
  }

  private async run(args: string[]) {
    const result = await this.runner.run(this.executable, args, { timeoutMs: 120_000 });
    if (result.exitCode !== 0)
      throw new PcbError(
        'EXTERNAL_TOOL_FAILED',
        result.stderr.trim() || `KiCad command failed: ${args.slice(0, 3).join(' ')}`,
      );
    return result;
  }
}

function procurementFindings(request: ManufacturingExportRequest): Finding[] {
  const records = new Map(request.policy.procurement.map((item) => [item.reference, item]));
  return request.board.footprints.flatMap((footprint) => {
    const record = records.get(footprint.reference);
    if (record?.dnp || (record?.manufacturer && record.manufacturerPartNumber)) return [];
    return [
      {
        code: 'MANUFACTURING_PROCUREMENT_MISSING',
        severity: request.policy.failOnMissingProcurement
          ? ('error' as const)
          : ('warning' as const),
        message: `${footprint.reference} lacks complete manufacturer identity.`,
        reference: footprint.reference,
        remediation: 'Add manufacturer and manufacturerPartNumber to the export policy.',
      },
    ];
  });
}

async function collectArtifacts(
  stage: string,
  required: ManufacturingArtifactKind[],
): Promise<Artifact[]> {
  const files = (await walk(stage)).sort();
  return Promise.all(
    files.map(async (path) => {
      const data = await readFile(path);
      if (!data.length)
        throw new PcbError(
          'ENGINEERING_VALIDATION_FAILED',
          `Export is empty: ${relative(stage, path)}.`,
        );
      const kind = artifactKind(relative(stage, path), required);
      const validator = validateArtifact(kind, path, data);
      return {
        kind,
        path: relative(stage, path).split('\\').join('/'),
        sha256: `sha256:${hash(data)}`,
        bytes: data.length,
        mediaType: mediaType(path),
        validator,
      };
    }),
  );
}

function verifyRequired(request: ManufacturingExportRequest, artifacts: Artifact[]): void {
  for (const kind of request.policy.requiredArtifacts)
    if (!artifacts.some((artifact) => artifact.kind === kind))
      throw new PcbError('ENGINEERING_VALIDATION_FAILED', `Required artifact is missing: ${kind}.`);
  if (request.policy.requiredArtifacts.includes('gerber')) {
    const names = artifacts.filter((item) => item.kind === 'gerber').map((item) => item.path);
    for (const layer of request.policy.gerber.layers) {
      const token = layer.replace('.', '_').toLowerCase();
      if (!names.some((name) => name.toLowerCase().includes(token)))
        throw new PcbError(
          'ENGINEERING_VALIDATION_FAILED',
          `Expected Gerber layer is missing: ${layer}.`,
        );
    }
  }
}

function artifactKind(
  path: string,
  required: ManufacturingArtifactKind[],
): ManufacturingArtifactKind {
  if (path.startsWith('gerbers/')) return 'gerber';
  if (path.startsWith('drill/')) return 'drill';
  if (path === 'documents/fabrication.pdf') return 'fabrication-pdf';
  if (path === 'documents/assembly.svg') return 'assembly-svg';
  if (path === 'documents/schematic.pdf') return 'schematic-pdf';
  if (path === 'models/board.step') return 'step';
  if (path === 'bom.csv') return 'bom';
  if (path === 'placement.csv') return 'placement';
  if (path === 'stackup.md') return 'stackup-notes';
  if (path === 'impedance.md') return 'impedance-notes';
  if (path === 'test-points.json') return 'test-points';
  throw new PcbError(
    'ENGINEERING_VALIDATION_FAILED',
    `Unexpected export artifact: ${path}; required ${required.join(', ')}.`,
  );
}

function validateArtifact(kind: ManufacturingArtifactKind, path: string, data: Buffer): string {
  const text = data.toString('utf8');
  if (kind === 'gerber' && extname(path).toLowerCase() === '.gbrjob') {
    JSON.parse(text);
    return 'gerber-job-v1';
  }
  if (
    kind === 'gerber' &&
    (!text.includes('%FS') || !text.includes('%MO') || !text.trimEnd().endsWith('M02*'))
  )
    invalid(path, 'Gerber X2 structural parser');
  if (kind === 'drill' && (!text.startsWith('M48') || !text.trimEnd().endsWith('M30')))
    invalid(path, 'Excellon structural parser');
  if ((kind === 'bom' || kind === 'placement') && text.trim().split(/\r?\n/).length < 2)
    invalid(path, 'CSV record parser');
  if ((kind === 'fabrication-pdf' || kind === 'schematic-pdf') && !text.startsWith('%PDF-'))
    invalid(path, 'PDF signature parser');
  if (kind === 'assembly-svg' && !/<svg(?:\s|>)/i.test(text)) invalid(path, 'SVG XML parser');
  if (kind === 'step' && (!text.startsWith('ISO-10303-21;') || !text.includes('END-ISO-10303-21;')))
    invalid(path, 'STEP physical-file parser');
  if (kind === 'test-points') JSON.parse(text);
  return `${kind}-v1`;
}

function invalid(path: string, validator: string): never {
  throw new PcbError('ENGINEERING_VALIDATION_FAILED', `${validator} rejected ${path}.`);
}

function bomCsv(request: ManufacturingExportRequest): string {
  const procurement = new Map(request.policy.procurement.map((item) => [item.reference, item]));
  const groups = new Map<string, { quantity: number; references: string[]; values: string[] }>();
  for (const footprint of request.board.footprints) {
    const record = procurement.get(footprint.reference);
    const values = [
      footprint.value,
      footprint.libraryId,
      record?.manufacturer ?? '',
      record?.manufacturerPartNumber ?? '',
      String(record?.dnp ?? false),
      [...(record?.variants ?? [])].sort().join('|'),
    ];
    const key = values.join('\u0000');
    const group = groups.get(key) ?? { quantity: 0, references: [], values };
    group.quantity += 1;
    group.references.push(footprint.reference);
    groups.set(key, group);
  }
  const rows = [...groups.values()]
    .sort((a, b) => a.references[0]!.localeCompare(b.references[0]!))
    .map((group) => [group.quantity, group.references.sort().join(' '), ...group.values]);
  return csv([
    [
      'quantity',
      'references',
      'value',
      'footprint',
      'manufacturer',
      'manufacturer_part_number',
      'dnp',
      'variants',
    ],
    ...rows,
  ]);
}

function placementCsv(request: ManufacturingExportRequest): string {
  const records = new Map(request.policy.procurement.map((item) => [item.reference, item]));
  const rows = request.board.footprints
    .map((footprint) => {
      const bottom = footprint.layer.startsWith('B.');
      const raw = footprint.rotationDeg ?? 0;
      const rotation = (((bottom ? 360 - raw : raw) % 360) + 360) % 360;
      return [
        footprint.reference,
        footprint.value,
        footprint.position.x,
        footprint.position.y,
        rotation,
        bottom ? 'bottom' : 'top',
        records.get(footprint.reference)?.dnp ?? false,
      ];
    })
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return csv([
    [
      'reference',
      'value',
      'centroid_x_mm',
      'centroid_y_mm',
      'rotation_deg_ccw_top_view',
      'side',
      'dnp',
    ],
    ...rows,
  ]);
}

function stackupNotes(request: ManufacturingExportRequest): string {
  const rows = request.board.stackup.layers.map(
    (layer) =>
      `| ${layer.name} | ${layer.type} | ${layer.thicknessMm ?? ''} | ${layer.material ?? ''} | ${layer.copperWeightOz ?? ''} |`,
  );
  return `# Stack-up notes\n\nSource: ${request.board.sourcePath}\nSource hash: ${request.board.sourceHash}\nBoard thickness: ${request.board.thicknessMm} mm\nFinish: ${request.board.stackup.finish ?? 'unspecified'}\n\n| Layer | Type | Thickness mm | Material | Copper oz |\n|---|---|---:|---|---:|\n${rows.join('\n')}\n`;
}

function impedanceNotes(request: ManufacturingExportRequest): string {
  const classes = request.board.rules.netClasses
    .map(
      (item) =>
        `- ${item.name}: width ${item.trackWidthMm ?? 'unspecified'} mm, clearance ${item.clearanceMm ?? 'unspecified'} mm`,
    )
    .join('\n');
  return `# Impedance and routing notes\n\nSource hash: ${request.board.sourceHash}\n\nNo field-solver impedance result is implied. Validate controlled-impedance requirements with the fabricator.\n\n${classes || '- No net classes declared.'}\n`;
}

function testPointReport(request: ManufacturingExportRequest): string {
  const nets = new Map(request.board.nets.map((net) => [net.id, net.name]));
  const points = request.board.footprints
    .filter((item) => /^TP/i.test(item.reference))
    .flatMap((footprint) =>
      footprint.pads.map((pad) => ({
        reference: footprint.reference,
        pad: pad.number,
        net: pad.netId === undefined ? null : (nets.get(pad.netId) ?? null),
        xMm: pad.position.x,
        yMm: pad.position.y,
        side: footprint.layer.startsWith('B.') ? 'bottom' : 'top',
      })),
    )
    .sort((a, b) => a.reference.localeCompare(b.reference) || a.pad.localeCompare(b.pad));
  return `${JSON.stringify({ schemaVersion: '1.0', sourceHash: request.board.sourceHash, points }, null, 2)}\n`;
}

function csv(rows: Array<Array<string | number | boolean>>): string {
  return `${rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n')}\n`;
}
async function walk(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name === 'manifest.json') continue;
    if (entry.isDirectory()) files.push(...(await walk(join(root, entry.name))));
    else files.push(join(root, entry.name));
  }
  return files;
}
async function normalizeVolatileMetadata(root: string): Promise<void> {
  const normalizedExtensions = new Set([
    '.gbr',
    '.gbrjob',
    '.gtl',
    '.gbl',
    '.gts',
    '.gbs',
    '.gto',
    '.gbo',
    '.gm1',
    '.drl',
    '.pdf',
    '.svg',
    '.step',
  ]);
  for (const path of await walk(root)) {
    if (!normalizedExtensions.has(extname(path).toLowerCase())) continue;
    const data = await readFile(path);
    const normalized = data
      .toString('latin1')
      .replaceAll(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/g, '1970-01-01T00:00:00')
      .replaceAll(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/g, '1970-01-01 00:00:00')
      .replaceAll(/\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}/g, '1970/01/01 00:00:00')
      .replaceAll(/D:\d{14}/g, 'D:19700101000000');
    await writeFile(path, Buffer.from(normalized, 'latin1'));
  }
}
async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
function hash(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
function mediaType(path: string): string {
  return (
    (
      {
        '.csv': 'text/csv',
        '.drl': 'application/x-excellon',
        '.gbr': 'application/x-gerber',
        '.gtl': 'application/x-gerber',
        '.gbl': 'application/x-gerber',
        '.gts': 'application/x-gerber',
        '.gbs': 'application/x-gerber',
        '.gto': 'application/x-gerber',
        '.gbo': 'application/x-gerber',
        '.gm1': 'application/x-gerber',
        '.pdf': 'application/pdf',
        '.svg': 'image/svg+xml',
        '.step': 'model/step',
        '.md': 'text/markdown',
        '.json': 'application/json',
        '.gbrjob': 'application/json',
      } as Record<string, string>
    )[extname(path).toLowerCase()] ?? 'application/octet-stream'
  );
}
