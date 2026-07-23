import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runtimeCapabilityReportSchema } from '@pcb/contracts';
import { KicadCliAdapter } from './kicad-cli-adapter.js';
import type { ProcessResult, ProcessRunner, WorkspaceAuthorizer } from '@pcb/infrastructure';

class FakeRunner implements ProcessRunner {
  readonly calls: string[][] = [];
  result = processResult('9.0.2\n');
  readonly results = new Map<string, ProcessResult>();
  failure: Error | undefined;
  async run(_command: string, args: readonly string[]) {
    this.calls.push([...args]);
    if (this.failure) throw this.failure;
    const result = this.results.get(args.join(' ')) ?? this.result;
    const outputIndex = args.indexOf('--output');
    if (outputIndex >= 0) {
      const output = args[outputIndex + 1]!;
      if (args.includes('export') && args.includes('pdf')) await writeFile(output, '%PDF-1.7\n');
      else if (args.includes('export') && args.includes('svg')) {
        await mkdir(output, { recursive: true });
        await writeFile(join(output, 'controller.svg'), '<svg/>');
      } else await writeFile(output, report(result.exitCode !== 0));
    }
    return result;
  }
}

describe('KicadCliAdapter', () => {
  it('discovers a ready container runtime and conventional libraries', async () => {
    const runner = new FakeRunner();
    const report = await new KicadCliAdapter(runner, {
      executable: './tools/development/kicad-cli-docker',
      runtimeMode: 'container',
    }).discoverCapabilities();
    expect(report.schemaVersion).toBe('1.0');
    expect(report.status).toBe('ready');
    expect(report.kicad).toMatchObject({ version: '9.0.2', major: 9, supported: true });
    expect(report.features).toMatchObject({ erc: true, drc: true, ipcApi: false });
    expect(report.libraries.source).toBe('convention');
    expect(report.libraries.symbols).toBe('/usr/share/kicad/symbols');
    expect(runtimeCapabilityReportSchema.parse(report)).toEqual(report);
    expect(runner.calls).toEqual([
      ['version'],
      ['sch', '--help'],
      ['pcb', '--help'],
      ['jobset', '--help'],
    ]);
  });

  it('returns an actionable unavailable report when the runtime cannot start', async () => {
    const runner = new FakeRunner();
    runner.failure = new Error('spawn ENOENT');
    const report = await new KicadCliAdapter(runner, {
      executable: '/missing/kicad-cli',
      runtimeMode: 'native',
    }).discoverCapabilities();
    expect(report.status).toBe('unavailable');
    expect(report.diagnostics[0]).toMatchObject({
      code: 'KICAD_UNAVAILABLE',
      severity: 'error',
    });
    expect(report.diagnostics[0]?.remediation).toContain('docker:kicad:build');
  });

  it('classifies unsupported KiCad majors as incompatible', async () => {
    const runner = new FakeRunner();
    runner.result = processResult('10.0.1\n');
    const report = await new KicadCliAdapter(runner).discoverCapabilities();
    expect(report.status).toBe('incompatible');
    expect(report.diagnostics.some(({ code }) => code === 'KICAD_VERSION_UNSUPPORTED')).toBe(true);
  });

  it('returns remediation when the version command exits unsuccessfully', async () => {
    const runner = new FakeRunner();
    runner.results.set('version', processResult('', 'runtime failure', 1));
    const report = await new KicadCliAdapter(runner).discoverCapabilities();
    expect(report.status).toBe('unavailable');
    expect(report.diagnostics.some(({ code }) => code === 'KICAD_VERSION_FAILED')).toBe(true);
  });

  it('reports degraded command coverage without hiding available features', async () => {
    const runner = new FakeRunner();
    runner.results.set('jobset --help', processResult('', 'unknown command', 2));
    const report = await new KicadCliAdapter(runner).discoverCapabilities();
    expect(report.status).toBe('degraded');
    expect(report.commands['jobset']).toBe(false);
    expect(report.features.erc).toBe(true);
  });

  it('inspects project files and reports the KiCad version', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pcb-test-'));
    const project = join(directory, 'controller.kicad_pro');
    await writeFile(project, '{}');
    await writeFile(join(directory, 'controller.kicad_pcb'), '(kicad_pcb)');
    const runner = new FakeRunner();
    const summary = await new KicadCliAdapter(runner).inspectProject(project);
    expect(summary.projectName).toBe('controller');
    expect(summary.files).toHaveLength(2);
    expect(runner.calls[0]).toEqual(['version']);
  });

  it('authorizes project paths before filesystem access', async () => {
    const runner = new FakeRunner();
    const workspace: WorkspaceAuthorizer = {
      authorizeRead: () => Promise.reject(new Error('workspace denied')),
      authorizeWrite: (path) => Promise.resolve(path),
    };
    const adapter = new KicadCliAdapter(runner, { workspace });

    await expect(adapter.inspectProject('/outside/controller.kicad_pro')).rejects.toThrow(
      'workspace denied',
    );
    expect(runner.calls).toEqual([]);
  });

  it('runs ERC and DRC with safe argument arrays', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pcb-test-'));
    const schematic = join(directory, 'controller.kicad_sch');
    const board = join(directory, 'controller.kicad_pcb');
    await writeFile(schematic, '(kicad_sch)');
    await writeFile(board, '(kicad_pcb)');
    const runner = new FakeRunner();
    const adapter = new KicadCliAdapter(runner);
    expect((await adapter.runErc(schematic)).passed).toBe(true);
    runner.result = processResult('', 'clearance violation', 5);
    const drc = await adapter.runDrc(board);
    expect(drc.passed).toBe(false);
    expect(drc.findings[0]?.severity).toBe('error');
    expect(runner.calls[0]?.slice(0, 2)).toEqual(['sch', 'erc']);
    expect(runner.calls[1]?.slice(0, 2)).toEqual(['pcb', 'drc']);
  });

  it('exports schematic PDF and SVG review artifacts through KiCad CLI', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pcb-test-'));
    const schematic = join(directory, 'controller.kicad_sch');
    const artifacts = join(directory, 'artifacts');
    await writeFile(schematic, '(kicad_sch)');
    const runner = new FakeRunner();
    const exported = await new KicadCliAdapter(runner).exportReviewArtifacts(schematic, artifacts);

    expect(exported).toEqual([
      expect.objectContaining({
        kind: 'kicad-pdf',
        path: join(artifacts, 'schematic.pdf'),
      }),
      expect.objectContaining({
        kind: 'kicad-svg',
        path: join(artifacts, 'kicad-svg/controller.svg'),
      }),
    ]);
    expect(exported.every((artifact) => /^sha256:[a-f0-9]{64}$/.test(artifact.fingerprint))).toBe(
      true,
    );
    expect(runner.calls).toEqual([
      ['sch', 'export', 'pdf', '--output', join(artifacts, 'schematic.pdf'), schematic],
      ['sch', 'export', 'svg', '--output', join(artifacts, 'kicad-svg'), schematic],
    ]);
  });
});

function processResult(stdout: string, stderr = '', exitCode = 0): ProcessResult {
  return {
    stdout,
    stderr,
    exitCode,
    signal: null,
    outcome: exitCode === 0 ? 'success' : 'failure',
  };
}

function report(withViolation: boolean): string {
  return JSON.stringify({
    $schema: 'https://schemas.kicad.org/erc.v1.json',
    coordinate_units: 'mm',
    date: '2026-07-12T11:55:42+0000',
    kicad_version: '9.0.7',
    source: 'controller.kicad_sch',
    sheets: [
      {
        path: '/',
        uuid_path: '/root',
        violations: withViolation
          ? [
              {
                description: 'Clearance violation',
                items: [],
                severity: 'error',
                type: 'clearance',
              },
            ]
          : [],
      },
    ],
  });
}
