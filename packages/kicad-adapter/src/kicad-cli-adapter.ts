import { access, readdir } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import type { CheckFinding, CheckReport, ProjectSummary } from '@pcb/contracts';
import { PcbError, type PcbAutomationPort } from '@pcb/core';
import type { ProcessRunner } from './process-runner.js';

const kinds = {
  '.kicad_pro': 'project',
  '.kicad_sch': 'schematic',
  '.kicad_pcb': 'board',
} as const;

export class KicadCliAdapter implements PcbAutomationPort {
  constructor(
    private readonly runner: ProcessRunner,
    private readonly executable = process.env['KICAD_CLI'] ?? 'kicad-cli',
  ) {}

  async inspectProject(inputPath: string): Promise<ProjectSummary> {
    const path = resolve(inputPath);
    await access(path);
    const directory = Object.hasOwn(kinds, extname(path)) ? dirname(path) : path;
    const entries = await readdir(directory, { withFileTypes: true });
    const files = entries
      .filter((entry) => entry.isFile() && extname(entry.name) in kinds)
      .map((entry) => ({
        kind: kinds[extname(entry.name) as keyof typeof kinds],
        path: resolve(directory, entry.name),
      }));
    const version = await this.runner.run(this.executable, ['version']);
    if (version.exitCode !== 0)
      throw new PcbError('KICAD_UNAVAILABLE', version.stderr.trim() || 'kicad-cli is unavailable');
    return {
      projectPath: path,
      projectName: basename(path, extname(path)),
      files,
      kicadVersion: version.stdout.trim(),
    };
  }

  runErc(path: string): Promise<CheckReport> {
    return this.runCheck('erc', path);
  }
  runDrc(path: string): Promise<CheckReport> {
    return this.runCheck('drc', path);
  }

  private async runCheck(kind: 'erc' | 'drc', inputPath: string): Promise<CheckReport> {
    const source = resolve(inputPath);
    await access(source);
    const output = resolve(tmpdir(), `pcb-${kind}-${randomUUID()}.json`);
    const area = kind === 'erc' ? 'sch' : 'pcb';
    const result = await this.runner.run(this.executable, [
      area,
      kind,
      '--format',
      'json',
      '--output',
      output,
      source,
    ]);
    const findings: CheckFinding[] = result.stderr.trim()
      ? [
          {
            code: 'KICAD_DIAGNOSTIC',
            severity: result.exitCode === 0 ? 'warning' : 'error',
            message: result.stderr.trim(),
          },
        ]
      : [];
    return {
      kind,
      source,
      passed: result.exitCode === 0,
      findings,
      generatedAt: new Date().toISOString(),
    };
  }
}
