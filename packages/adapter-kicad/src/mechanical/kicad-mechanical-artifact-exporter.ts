import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import {
  PcbError,
  type MechanicalArtifactExporterPort,
  type MechanicalArtifactExportRequest,
  type MechanicalArtifactExportResult,
} from '@pcb/core';
import type { ProcessRunner, WorkspaceAuthorizer } from '@pcb/infrastructure';

export class KicadMechanicalArtifactExporter implements MechanicalArtifactExporterPort {
  private readonly executable: string;
  public constructor(
    private readonly runner: ProcessRunner,
    private readonly workspace: WorkspaceAuthorizer,
    options: { executable?: string } = {},
  ) {
    this.executable = options.executable ?? process.env['KICAD_CLI'] ?? 'kicad-cli';
  }

  public async exportArtifacts(
    request: MechanicalArtifactExportRequest,
  ): Promise<MechanicalArtifactExportResult> {
    const board = await this.workspace.authorizeRead(request.boardPath);
    const output = await this.workspace.authorizeWrite(request.outputDirectory);
    const stage = await this.workspace.authorizeWrite(
      join(dirname(output), `.${basename(output)}.staging-${randomUUID()}`),
    );
    const backup = await this.workspace.authorizeWrite(
      join(dirname(output), `.${basename(output)}.backup-${randomUUID()}`),
    );
    let movedExisting = false;
    let committed = false;
    try {
      await mkdir(join(stage, 'renders'), { recursive: true });
      const version = await this.run(['version']);
      for (const view of request.profile.renders.views) {
        const path = join(stage, 'renders', `${view.id}.png`);
        await this.run([
          'pcb',
          'render',
          '--output',
          path,
          '--width',
          String(request.profile.renders.width),
          '--height',
          String(request.profile.renders.height),
          '--side',
          view.side,
          '--background',
          view.background,
          '--quality',
          request.profile.renders.quality,
          '--preset',
          request.profile.renders.preset,
          '--zoom',
          String(view.zoom),
          '--pan',
          view.pan,
          '--rotate',
          normalizeRotation(view.rotate),
          ...(view.perspective ? ['--perspective'] : []),
          board,
        ]);
        await writeFile(path, normalizePng(await readFile(path)));
      }
      await mkdir(join(stage, 'models'), { recursive: true });
      const step = join(stage, 'models', 'board.step');
      await this.run([
        'pcb',
        'export',
        'step',
        '--output',
        step,
        '--force',
        '--subst-models',
        board,
      ]);
      await normalizeStep(step);
      const artifacts = await Promise.all([
        ...request.profile.renders.views.map(async (view) => {
          const path = join(stage, 'renders', `${view.id}.png`);
          const data = await readFile(path);
          const dimensions = validatePng(
            data,
            request.profile.renders.width,
            request.profile.renders.height,
            path,
          );
          return artifact(stage, path, data, 'render' as const, view.id, dimensions);
        }),
        (async () => {
          const data = await readFile(step);
          validateStep(data, step);
          return artifact(stage, step, data, 'step' as const);
        })(),
      ]);
      const base = {
        schemaVersion: '1.0',
        sourceHash: request.sourceHash,
        tool: { name: 'kicad-cli' as const, version: version.stdout.trim() },
        profile: request.profile,
        artifacts,
      };
      const result: MechanicalArtifactExportResult = {
        artifacts,
        tool: base.tool,
        manifestHash: `sha256:${hash(canonical(base))}`,
      };
      await writeFile(
        join(stage, 'artifact-manifest.json'),
        `${JSON.stringify({ ...base, manifestHash: result.manifestHash }, null, 2)}\n`,
      );
      if (await exists(output)) {
        await rename(output, backup);
        movedExisting = true;
      }
      await rename(stage, output);
      committed = true;
      if (movedExisting) await rm(backup, { recursive: true, force: true });
      return result;
    } catch (error) {
      if (movedExisting && !(await exists(output)) && (await exists(backup)))
        await rename(backup, output);
      throw error;
    } finally {
      if (!committed) await rm(stage, { recursive: true, force: true });
      if (committed || !movedExisting) await rm(backup, { recursive: true, force: true });
    }
  }

  private async run(args: string[]) {
    const result = await this.runner.run(this.executable, args, { timeoutMs: 180_000 });
    if (result.exitCode !== 0)
      throw new PcbError(
        'EXTERNAL_TOOL_FAILED',
        result.stderr.trim() ||
          result.stdout.trim() ||
          `KiCad command failed: ${args.slice(0, 3).join(' ')}`,
      );
    return result;
  }
}

function normalizeRotation(value: string): string {
  return value
    .split(',')
    .map((part) => {
      const angle = Number(part);
      return String(((angle % 360) + 360) % 360);
    })
    .join(',');
}

function normalizePng(data: Buffer): Buffer {
  const signature = data.subarray(0, 8);
  if (!signature.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return data;
  const output = [signature];
  let offset = 8;
  while (offset + 12 <= data.length) {
    const length = data.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > data.length) return data;
    const type = data.toString('ascii', offset + 4, offset + 8);
    if (!['tIME', 'tEXt', 'zTXt', 'iTXt', 'eXIf'].includes(type))
      output.push(data.subarray(offset, end));
    offset = end;
    if (type === 'IEND') break;
  }
  return Buffer.concat(output);
}

async function normalizeStep(path: string): Promise<void> {
  const normalized = (await readFile(path, 'utf8')).replaceAll(
    /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/g,
    '1970-01-01T00:00:00',
  );
  await writeFile(path, normalized);
}

function validatePng(data: Buffer, width: number, height: number, path: string) {
  if (
    data.length < 33 ||
    !data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    data.toString('ascii', 12, 16) !== 'IHDR'
  )
    throw new PcbError('ENGINEERING_VALIDATION_FAILED', `PNG validator rejected ${path}.`);
  const actual = { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (
    actual.width > width ||
    actual.height > height ||
    width - actual.width > 64 ||
    height - actual.height > 64
  )
    throw new PcbError(
      'ENGINEERING_VALIDATION_FAILED',
      `PNG viewport ${actual.width}x${actual.height} is outside the governed ${width}x${height} request for ${path}.`,
    );
  return actual;
}

function validateStep(data: Buffer, path: string): void {
  const text = data.toString('utf8');
  if (!text.startsWith('ISO-10303-21;') || !text.includes('END-ISO-10303-21;'))
    throw new PcbError('ENGINEERING_VALIDATION_FAILED', `STEP validator rejected ${path}.`);
}

function artifact(
  root: string,
  path: string,
  data: Buffer,
  kind: 'render',
  viewId: string,
  dimensions: { width: number; height: number },
): {
  path: string;
  sha256: string;
  bytes: number;
  kind: 'render';
  viewId: string;
  width: number;
  height: number;
};
function artifact(
  root: string,
  path: string,
  data: Buffer,
  kind: 'step',
): { path: string; sha256: string; bytes: number; kind: 'step' };
function artifact(
  root: string,
  path: string,
  data: Buffer,
  kind: 'render' | 'step',
  viewId?: string,
  dimensions?: { width: number; height: number },
) {
  const base = {
    path: relative(root, path).split('\\').join('/'),
    sha256: `sha256:${hash(data)}`,
    bytes: data.length,
  };
  if (kind === 'render' && viewId && dimensions) return { ...base, kind, viewId, ...dimensions };
  return { ...base, kind: 'step' as const };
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
