import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BoardReadModel, ManufacturingExportPolicy } from '@pcb/contracts';
import { WorkspaceBoundary, type ProcessResult, type ProcessRunner } from '@pcb/infrastructure';
import { KicadManufacturingExporter } from './kicad-manufacturing-exporter.js';

const point = (x: number, y: number) => ({ x, y, unit: 'mm' as const });
const source = (uuid: string) => ({ path: `/${uuid}`, uuid });
const board: BoardReadModel = {
  schemaVersion: '1.0',
  sourcePath: 'controller.kicad_pcb',
  sourceHash: `sha256:${'a'.repeat(64)}`,
  kicadVersion: '9.0.7',
  thicknessMm: 1.6,
  layers: [{ id: 0, name: 'F.Cu', type: 'signal', copper: true }],
  nets: [
    { id: 0, name: '' },
    { id: 1, name: 'GND' },
  ],
  footprints: [
    {
      id: 'r1',
      libraryId: 'R_0603',
      reference: 'R1',
      value: '10k',
      layer: 'F.Cu',
      position: point(10, 20),
      rotationDeg: 90,
      source: source('r1'),
      pads: [],
    },
    {
      id: 'tp1',
      libraryId: 'TP',
      reference: 'TP1',
      value: 'TEST',
      layer: 'B.Cu',
      position: point(3, 4),
      rotationDeg: 30,
      source: source('tp1'),
      pads: [
        {
          id: 'tp-pad',
          number: '1',
          type: 'smd',
          shape: 'circle',
          position: point(3, 4),
          netId: 1,
          source: source('tp-pad'),
        },
      ],
    },
  ],
  tracks: [],
  vias: [],
  zones: [],
  graphics: [],
  groups: [],
  dimensions: [],
  rules: { netClasses: [{ name: 'Default', trackWidthMm: 0.25, clearanceMm: 0.2, nets: ['GND'] }] },
  stackup: {
    finish: 'ENIG',
    layers: [
      {
        name: 'F.Cu',
        type: 'copper',
        thicknessMm: 0.035,
        material: null,
        epsilonR: null,
        lossTangent: null,
        copperWeightOz: 1,
      },
    ],
  },
  diagnostics: [],
};
const required = [
  'gerber',
  'drill',
  'fabrication-pdf',
  'assembly-svg',
  'step',
  'bom',
  'placement',
  'stackup-notes',
  'impedance-notes',
  'test-points',
] as const;
const policy: ManufacturingExportPolicy = {
  schemaVersion: '1.0',
  name: 'production',
  requiredArtifacts: [...required],
  gerber: { layers: ['F.Cu', 'Edge.Cuts'], useProtelExtensions: true },
  drill: { units: 'mm', zeroSuppression: 'decimal' },
  placement: { rotationConvention: 'counter-clockwise-degrees-viewed-from-top' },
  procurement: [
    {
      reference: 'R1',
      manufacturer: 'Yageo',
      manufacturerPartNumber: 'RC0603FR-0710KL',
      dnp: false,
      variants: ['production'],
    },
    {
      reference: 'TP1',
      manufacturer: 'Keystone',
      manufacturerPartNumber: '5015',
      dnp: false,
      variants: [],
    },
  ],
  failOnMissingProcurement: true,
};

class FakeRunner implements ProcessRunner {
  failCommand: string | undefined;
  omitGerber = false;
  readonly calls: string[][] = [];
  async run(_command: string, args: readonly string[]): Promise<ProcessResult> {
    this.calls.push([...args]);
    if (this.failCommand && args.slice(0, 4).join(' ') === this.failCommand)
      return result('', 'simulated export failure', 2);
    if (args[0] === 'version') return result('9.0.7\n');
    const index = args.indexOf('--output');
    const output = args[index + 1]!;
    if (args[2] === 'gerbers') {
      await mkdir(output, { recursive: true });
      await writeFile(join(output, 'controller-F_Cu.gtl'), '%FSLAX46Y46*%\n%MOMM*%\nM02*\n');
      if (!this.omitGerber)
        await writeFile(join(output, 'controller-Edge_Cuts.gm1'), '%FSLAX46Y46*%\n%MOMM*%\nM02*\n');
    } else {
      await mkdir(args[2] === 'drill' ? output : dirname(output), { recursive: true });
      if (args[2] === 'drill')
        await writeFile(join(output, 'controller.drl'), 'M48\nMETRIC\n%\nM30\n');
      else if (args.includes('pdf'))
        await writeFile(output, '%PDF-1.7\n/CreationDate (D:20260713072607)\n%%EOF\n');
      else if (args.includes('svg'))
        await writeFile(output, '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n');
      else if (args.includes('step'))
        await writeFile(output, 'ISO-10303-21;\nHEADER;ENDSEC;\nEND-ISO-10303-21;\n');
    }
    return result('');
  }
}

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'manufacturing-export-'));
  await mkdir(join(root, 'artifacts'));
  await writeFile(join(root, 'controller.kicad_pcb'), '(kicad_pcb)');
  const runner = new FakeRunner();
  const exporter = new KicadManufacturingExporter(
    runner,
    new WorkspaceBoundary(root, { writeRoots: ['artifacts'] }),
  );
  return { root, runner, exporter };
}

describe('KicadManufacturingExporter', () => {
  it('creates deterministic, independently validated artifacts and manifest', async () => {
    const { root, runner, exporter } = await setup();
    const request = {
      boardPath: 'controller.kicad_pcb',
      outputDirectory: 'artifacts/release',
      board,
      policy,
    };
    const first = await exporter.exportPackage(request);
    const second = await exporter.exportPackage(request);
    expect(second).toEqual(first);
    expect(first.passed).toBe(true);
    expect(first.artifacts.map((item) => item.kind)).toEqual(expect.arrayContaining([...required]));
    expect(first.artifacts.every((item) => item.bytes > 0 && item.validator.endsWith('-v1'))).toBe(
      true,
    );
    expect(
      JSON.parse(await readFile(join(root, 'artifacts/release/manifest.json'), 'utf8')),
    ).toEqual(first);
    expect(await readFile(join(root, 'artifacts/release/placement.csv'), 'utf8')).toContain('330');
    expect(
      await readFile(join(root, 'artifacts/release/documents/fabrication.pdf'), 'utf8'),
    ).toContain('D:19700101000000');
    expect(runner.calls.some((args) => args.includes('--no-protel-ext'))).toBe(false);
    expect(runner.calls.some((args) => args.includes('--excellon-zeros-format'))).toBe(true);
  });

  it('keeps the prior package intact when KiCad fails', async () => {
    const { root, runner, exporter } = await setup();
    const request = {
      boardPath: 'controller.kicad_pcb',
      outputDirectory: 'artifacts/release',
      board,
      policy,
    };
    await exporter.exportPackage(request);
    const before = await readFile(join(root, 'artifacts/release/manifest.json'), 'utf8');
    runner.failCommand = 'pcb export gerbers --output';
    await expect(exporter.exportPackage(request)).rejects.toMatchObject({
      code: 'EXTERNAL_TOOL_FAILED',
    });
    expect(await readFile(join(root, 'artifacts/release/manifest.json'), 'utf8')).toBe(before);
  });

  it('rejects missing expected Gerber layers before publishing', async () => {
    const { root, runner, exporter } = await setup();
    runner.omitGerber = true;
    await expect(
      exporter.exportPackage({
        boardPath: 'controller.kicad_pcb',
        outputDirectory: 'artifacts/release',
        board,
        policy,
      }),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
    await expect(readFile(join(root, 'artifacts/release/manifest.json'))).rejects.toThrow();
  });

  it('gates release when procurement identity is missing', async () => {
    const { exporter } = await setup();
    const missing = {
      ...policy,
      procurement: policy.procurement.filter((item) => item.reference !== 'R1'),
    };
    const manifest = await exporter.exportPackage({
      boardPath: 'controller.kicad_pcb',
      outputDirectory: 'artifacts/release',
      board,
      policy: missing,
    });
    expect(manifest.passed).toBe(false);
    expect(manifest.findings).toContainEqual(
      expect.objectContaining({
        code: 'MANUFACTURING_PROCUREMENT_MISSING',
        reference: 'R1',
        severity: 'error',
      }),
    );
  });
});

function result(stdout: string, stderr = '', exitCode = 0): ProcessResult {
  return {
    stdout,
    stderr,
    exitCode,
    signal: null,
    outcome: exitCode === 0 ? 'success' : 'failure',
  };
}
