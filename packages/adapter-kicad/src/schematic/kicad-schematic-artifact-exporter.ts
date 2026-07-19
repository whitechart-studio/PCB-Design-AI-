import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import {
  schematicExportEvidenceSchema,
  type SchematicExportArtifact,
  type SchematicExportEvidence,
} from '@pcb/contracts';
import { PcbError, type SchematicArtifactExporterPort } from '@pcb/core';
import type { ProcessRunner, WorkspaceAuthorizer } from '@pcb/infrastructure';

export class KicadSchematicArtifactExporter implements SchematicArtifactExporterPort {
  constructor(
    private readonly runner: ProcessRunner,
    private readonly workspace: WorkspaceAuthorizer,
    private readonly kicadExecutable = process.env['KICAD_CLI'] ?? 'kicad-cli',
    private readonly pdfToPngExecutable = process.env['PDFTOPPM'] ?? 'pdftoppm',
  ) {}

  async export(schematicPath: string, outputDirectory: string): Promise<SchematicExportEvidence> {
    const source = await this.workspace.authorizeRead(schematicPath);
    const output = await this.workspace.authorizeWrite(outputDirectory);
    await mkdir(output, { recursive: true });
    const temporary = await mkdtemp(join(tmpdir(), 'pcb-schematic-export-'));
    const pdf = join(temporary, 'schematic.pdf');
    const svgDirectory = join(temporary, 'svg');
    const pngPrefix = join(temporary, 'schematic');
    await mkdir(svgDirectory);
    try {
      const version = await this.run(this.kicadExecutable, ['version'], 'KiCad version');
      await this.run(
        this.kicadExecutable,
        ['sch', 'export', 'pdf', '--output', pdf, source],
        'KiCad schematic PDF export',
      );
      await this.run(
        this.kicadExecutable,
        ['sch', 'export', 'svg', '--output', svgDirectory, source],
        'KiCad schematic SVG export',
      );
      await this.run(
        this.pdfToPngExecutable,
        ['-png', '-r', '150', pdf, pngPrefix],
        'PDF to PNG conversion',
      );
      const generated = [
        pdf,
        ...(await filesWithExtension(svgDirectory, '.svg')),
        ...(await filesWithExtension(temporary, '.png')),
      ];
      const artifacts: SchematicExportArtifact[] = [];
      const pageCounters = { svg: 0, png: 0 };
      for (const path of generated.sort()) {
        const extension = extname(path).slice(1) as 'pdf' | 'svg' | 'png';
        const page = extension === 'pdf' ? undefined : pageNumber(path, ++pageCounters[extension]);
        const destination = join(output, normalizedName(extension, page));
        await copyFile(path, destination);
        const data = await readFile(destination);
        const dimensions = extension === 'svg' ? svgDimensions(data.toString('utf8')) : {};
        artifacts.push({
          kind: extension,
          path: destination,
          fingerprint: `sha256:${createHash('sha256').update(data).digest('hex')}`,
          bytes: (await stat(destination)).size,
          ...(page === undefined ? {} : { page }),
          ...dimensions,
        });
      }
      return schematicExportEvidenceSchema.parse({
        schemaVersion: '1.0',
        sourcePath: source,
        kicadVersion: version.stdout.trim(),
        artifacts,
      });
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  private async run(command: string, args: string[], label: string) {
    const result = await this.runner.run(command, args);
    if (result.exitCode !== 0)
      throw new PcbError(
        'EXTERNAL_TOOL_FAILED',
        `${label} failed: ${result.stderr.trim() || result.stdout.trim() || `exit ${result.exitCode}`}`,
        label.includes('PNG')
          ? 'Install Poppler pdftoppm or set PDFTOPPM to a compatible executable.'
          : 'Run pcb doctor and use the pinned KiCad 9.0.9 runtime.',
      );
    return result;
  }
}

async function filesWithExtension(directory: string, extension: string): Promise<string[]> {
  return (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && extname(entry.name).toLowerCase() === extension)
    .map((entry) => resolve(directory, entry.name))
    .sort();
}

function normalizedName(kind: 'pdf' | 'svg' | 'png', page?: number): string {
  if (kind === 'pdf') return 'schematic.pdf';
  return `schematic-page-${String(page ?? 1).padStart(2, '0')}.${kind}`;
}

function pageNumber(path: string, fallback: number): number {
  const match = /(?:-|_)(\d+)\.[^.]+$/.exec(basename(path));
  return match ? Number(match[1]) : Math.max(1, fallback);
}

function svgDimensions(svg: string): {
  width?: number;
  height?: number;
  pathCount: number;
  textCount: number;
  unreadableTextCount: number;
} {
  const fontSizes = [...svg.matchAll(/font-size\s*[:=]\s*["']?([\d.]+)/gi)].map((match) =>
    Number(match[1]),
  );
  const textMetrics = {
    pathCount: (svg.match(/<(?:path|line|rect|circle|polyline|polygon)\b/gi) ?? []).length,
    textCount: (svg.match(/<text\b/gi) ?? []).length,
    unreadableTextCount: fontSizes.filter((size) => Number.isFinite(size) && size < 1.2).length,
  };
  const viewBox = /\bviewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)["']/.exec(svg);
  if (viewBox?.[1] && viewBox[2])
    return { width: Number(viewBox[1]), height: Number(viewBox[2]), ...textMetrics };
  const width = /\bwidth=["']([\d.]+)/.exec(svg)?.[1];
  const height = /\bheight=["']([\d.]+)/.exec(svg)?.[1];
  return {
    ...(width ? { width: Number(width) } : {}),
    ...(height ? { height: Number(height) } : {}),
    ...textMetrics,
  };
}
