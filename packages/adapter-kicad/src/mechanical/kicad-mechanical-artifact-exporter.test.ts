import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MechanicalReviewProfile } from '@pcb/contracts';
import { WorkspaceBoundary, type ProcessResult, type ProcessRunner } from '@pcb/infrastructure';
import { KicadMechanicalArtifactExporter } from './kicad-mechanical-artifact-exporter.js';

const profile: MechanicalReviewProfile = {
  schemaVersion: '1.0',
  name: 'review-v1',
  requireModels: true,
  enclosure: {
    interior: { min: { x: 0, y: 0, z: -5 }, max: { x: 100, y: 100, z: 20 } },
    wallClearanceMm: 1,
    keepoutVolumes: [],
    cableAccessVolumes: [],
    mountingHoles: [],
  },
  componentBodies: [],
  renders: {
    width: 640,
    height: 480,
    quality: 'basic',
    preset: 'follow_plot_settings',
    views: [
      {
        id: 'top',
        side: 'top',
        background: 'opaque',
        perspective: false,
        rotate: '0,0,0',
        zoom: 1,
        pan: '0,0,0',
      },
      {
        id: 'bottom',
        side: 'bottom',
        background: 'opaque',
        perspective: false,
        rotate: '0,0,0',
        zoom: 1,
        pan: '0,0,0',
      },
      {
        id: 'isometric',
        side: 'top',
        background: 'transparent',
        perspective: false,
        rotate: '-45,0,45',
        zoom: 1,
        pan: '0,0,0',
      },
      {
        id: 'detail',
        side: 'top',
        background: 'transparent',
        perspective: false,
        rotate: '-20,0,25',
        zoom: 2,
        pan: '1,0,0',
      },
    ],
  },
};

class FakeRunner implements ProcessRunner {
  failRender = false;
  wrongDimensions = false;
  readonly calls: string[][] = [];
  async run(_command: string, args: readonly string[]): Promise<ProcessResult> {
    this.calls.push([...args]);
    if (args[0] === 'version') return result('9.0.7\n');
    if (this.failRender && args[1] === 'render') return result('', 'render failed', 2);
    const output = args[args.indexOf('--output') + 1]!;
    await mkdir(dirname(output), { recursive: true });
    if (args[1] === 'render') {
      const width = this.wrongDimensions ? 1 : Number(args[args.indexOf('--width') + 1]) - 16;
      const height = Number(args[args.indexOf('--height') + 1]) - 32;
      await writeFile(output, png(width, height, true));
    } else if (args.includes('step'))
      await writeFile(
        output,
        "ISO-10303-21;\nFILE_NAME('board','2026-07-13T10:00:00',('x'),('y'),'','','');\nEND-ISO-10303-21;\n",
      );
    return result('');
  }
}

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'mechanical-artifacts-'));
  await mkdir(join(root, 'artifacts'));
  await writeFile(join(root, 'board.kicad_pcb'), '(kicad_pcb)');
  const runner = new FakeRunner();
  const exporter = new KicadMechanicalArtifactExporter(
    runner,
    new WorkspaceBoundary(root, { writeRoots: ['artifacts'] }),
  );
  return { root, runner, exporter };
}

describe('KicadMechanicalArtifactExporter', () => {
  it('renders controlled views, strips volatile PNG metadata, and exports deterministic STEP', async () => {
    const { root, runner, exporter } = await setup();
    const request = {
      boardPath: 'board.kicad_pcb',
      sourceHash: `sha256:${'a'.repeat(64)}`,
      outputDirectory: 'artifacts/review',
      profile,
    };
    const first = await exporter.exportArtifacts(request);
    const second = await exporter.exportArtifacts(request);
    expect(second).toEqual(first);
    expect(first.artifacts.filter((item) => item.kind === 'render')).toHaveLength(4);
    expect(first.artifacts.find((item) => item.kind === 'step')?.bytes).toBeGreaterThan(0);
    expect(
      (await readFile(join(root, 'artifacts/review/renders/top.png'))).includes(
        Buffer.from('tEXt'),
      ),
    ).toBe(false);
    expect(await readFile(join(root, 'artifacts/review/models/board.step'), 'utf8')).toContain(
      '1970-01-01T00:00:00',
    );
    expect(runner.calls.some((args) => args.includes('--perspective'))).toBe(false);
    expect(runner.calls.some((args) => args.includes('315,0,45'))).toBe(true);
    expect(
      first.artifacts.find((item) => item.kind === 'render' && item.viewId === 'top'),
    ).toMatchObject({
      width: 624,
      height: 448,
    });
  });

  it('preserves the prior artifact set when rendering fails', async () => {
    const { root, runner, exporter } = await setup();
    const request = {
      boardPath: 'board.kicad_pcb',
      sourceHash: `sha256:${'a'.repeat(64)}`,
      outputDirectory: 'artifacts/review',
      profile,
    };
    await exporter.exportArtifacts(request);
    const before = await readFile(join(root, 'artifacts/review/artifact-manifest.json'), 'utf8');
    runner.failRender = true;
    await expect(exporter.exportArtifacts(request)).rejects.toMatchObject({
      code: 'EXTERNAL_TOOL_FAILED',
    });
    expect(await readFile(join(root, 'artifacts/review/artifact-manifest.json'), 'utf8')).toBe(
      before,
    );
  });

  it('rejects invalid image dimensions before publication', async () => {
    const { root, runner, exporter } = await setup();
    runner.wrongDimensions = true;
    await expect(
      exporter.exportArtifacts({
        boardPath: 'board.kicad_pcb',
        sourceHash: `sha256:${'a'.repeat(64)}`,
        outputDirectory: 'artifacts/review',
        profile,
      }),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
    await expect(readFile(join(root, 'artifacts/review/artifact-manifest.json'))).rejects.toThrow();
  });
});

function png(width: number, height: number, metadata: boolean): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = chunk(
    'IHDR',
    Buffer.concat([u32(width), u32(height), Buffer.from([8, 6, 0, 0, 0])]),
  );
  const text = metadata
    ? chunk('tEXt', Buffer.from('Creation Time\u00002026-07-13'))
    : Buffer.alloc(0);
  return Buffer.concat([signature, ihdr, text, chunk('IEND', Buffer.alloc(0))]);
}
function chunk(type: string, data: Buffer): Buffer {
  return Buffer.concat([u32(data.length), Buffer.from(type), data, Buffer.alloc(4)]);
}
function u32(value: number): Buffer {
  const data = Buffer.alloc(4);
  data.writeUInt32BE(value);
  return data;
}
function result(stdout: string, stderr = '', exitCode = 0): ProcessResult {
  return {
    stdout,
    stderr,
    exitCode,
    signal: null,
    outcome: exitCode === 0 ? 'success' : 'failure',
  };
}
