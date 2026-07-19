import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProcessRunner, ProcessResult } from '@pcb/infrastructure';
import { WorkspaceBoundary } from '@pcb/infrastructure';
import { KicadSchematicArtifactExporter } from './kicad-schematic-artifact-exporter.js';

describe('KicadSchematicArtifactExporter', () => {
  it('publishes deterministic KiCad PDF, SVG, and PNG evidence', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pcb-schematic-export-test-'));
    await mkdir(join(root, 'designs'));
    await mkdir(join(root, 'artifacts'));
    await writeFile(join(root, 'designs/reference.kicad_sch'), '(kicad_sch)');
    const report = await new KicadSchematicArtifactExporter(
      new FakeRunner(),
      new WorkspaceBoundary(root, { writeRoots: ['artifacts'] }),
      'kicad-cli',
      'pdftoppm',
    ).export('designs/reference.kicad_sch', 'artifacts/export');

    expect(report.kicadVersion).toBe('9.0.9');
    expect(report.artifacts.map((artifact) => artifact.kind).sort()).toEqual(['pdf', 'png', 'svg']);
    expect(report.artifacts.find((artifact) => artifact.kind === 'svg')).toMatchObject({
      page: 1,
      width: 420,
      height: 297,
      pathCount: 12,
    });
  });
});

class FakeRunner implements ProcessRunner {
  async run(command: string, args: readonly string[]): Promise<ProcessResult> {
    if (command === 'kicad-cli' && args[0] === 'version') return success('9.0.9\n');
    if (command === 'kicad-cli' && args.includes('pdf')) {
      const output = args[args.indexOf('--output') + 1]!;
      await writeFile(output, Buffer.alloc(2048, '%PDF'));
      return success();
    }
    if (command === 'kicad-cli' && args.includes('svg')) {
      const output = args[args.indexOf('--output') + 1]!;
      const shapes = Array.from({ length: 12 }, (_, index) => `<path d="M${index} 0 L1 1"/>`).join(
        '',
      );
      await writeFile(
        join(output, 'reference.svg'),
        `<svg width="420mm" height="297mm" viewBox="0 0 420 297">${shapes}${' '.repeat(2048)}</svg>`,
      );
      return success();
    }
    if (command === 'pdftoppm') {
      await writeFile(`${args.at(-1)!}-1.png`, Buffer.alloc(2048, 1));
      return success();
    }
    return { ...success(), exitCode: 1, outcome: 'failure' };
  }
}

function success(stdout = ''): ProcessResult {
  return { stdout, stderr: '', exitCode: 0, signal: null, outcome: 'success' };
}
