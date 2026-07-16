import { access, readFile, readdir, rm } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import type {
  CapabilityDiagnostic,
  CheckFailurePolicy,
  CheckReport,
  ProjectSummary,
  RuntimeCapabilityReport,
} from '@pcb/contracts';
import { errorMessage, PcbError, type PcbAutomationPort } from '@pcb/core';
import type { ProcessRunner, WorkspaceAuthorizer } from '@pcb/infrastructure';
import { parseKicadCheckReport } from '../verification/kicad-report-parser.js';

const kinds = {
  '.kicad_pro': 'project',
  '.kicad_sch': 'schematic',
  '.kicad_pcb': 'board',
} as const;

export class KicadCliAdapter implements PcbAutomationPort {
  private readonly executable: string;
  private readonly runtimeMode: 'native' | 'container';

  constructor(
    private readonly runner: ProcessRunner,
    options: {
      executable?: string;
      runtimeMode?: 'native' | 'container';
      workspace?: WorkspaceAuthorizer;
    } = {},
  ) {
    this.executable = options.executable ?? process.env['KICAD_CLI'] ?? 'kicad-cli';
    this.runtimeMode =
      options.runtimeMode ??
      (process.env['KICAD_RUNTIME_MODE'] === 'container' || this.executable.includes('docker')
        ? 'container'
        : 'native');
    this.workspace = options.workspace;
  }

  private readonly workspace: WorkspaceAuthorizer | undefined;

  async discoverCapabilities(): Promise<RuntimeCapabilityReport> {
    const diagnostics: CapabilityDiagnostic[] = [];
    const commands: Record<string, boolean> = {
      version: false,
      schematic: false,
      board: false,
      jobset: false,
    };
    let version: string | null = null;
    let major: number | null = null;

    try {
      const versionResult = await this.runner.run(this.executable, ['version']);
      commands['version'] = versionResult.exitCode === 0;
      if (versionResult.exitCode !== 0) {
        diagnostics.push({
          code: 'KICAD_VERSION_FAILED',
          severity: 'error',
          message: versionResult.stderr.trim() || 'KiCad version probe failed.',
          remediation:
            'Verify KICAD_CLI points to a working kicad-cli executable or Docker wrapper.',
        });
      } else {
        version = versionResult.stdout.trim();
        major = parseMajor(version);
      }

      for (const probe of [
        ['schematic', ['sch', '--help']],
        ['board', ['pcb', '--help']],
        ['jobset', ['jobset', '--help']],
      ] as const) {
        const result = await this.runner.run(this.executable, probe[1]);
        commands[probe[0]] = result.exitCode === 0;
      }
    } catch (error) {
      diagnostics.push({
        code: 'KICAD_UNAVAILABLE',
        severity: 'error',
        message: errorMessage(error),
        remediation: 'Install KiCad 9 or run npm run docker:kicad:build, then set KICAD_CLI.',
      });
    }

    const supported = major === 9;
    if (version && !supported)
      diagnostics.push({
        code: 'KICAD_VERSION_UNSUPPORTED',
        severity: 'error',
        message: `KiCad ${version} is outside the supported 9.0.x baseline.`,
        remediation:
          'Use the pinned KiCad 9.0.9 container or install a supported KiCad 9.0 release.',
      });
    const missingCommands = Object.entries(commands)
      .filter(([, available]) => !available)
      .map(([name]) => name);
    if (version && missingCommands.length)
      diagnostics.push({
        code: 'KICAD_CAPABILITIES_DEGRADED',
        severity: 'warning',
        message: `Unavailable command surfaces: ${missingCommands.join(', ')}.`,
        remediation: 'Confirm the KiCad installation matches the supported release baseline.',
      });

    return {
      schemaVersion: '1.0',
      status: !version
        ? 'unavailable'
        : !supported
          ? 'incompatible'
          : missingCommands.length
            ? 'degraded'
            : 'ready',
      runtime: {
        mode: this.runtimeMode,
        executable: this.executable,
        platform: process.platform,
        architecture: process.arch,
      },
      kicad: { version, major, supported },
      commands,
      features: {
        erc: Boolean(commands['schematic']),
        drc: Boolean(commands['board']),
        gerberExport: Boolean(commands['board']),
        stepExport: Boolean(commands['board']),
        ipcApi: false,
      },
      libraries: libraryPaths(this.runtimeMode),
      diagnostics,
      detectedAt: new Date().toISOString(),
    };
  }

  async inspectProject(inputPath: string): Promise<ProjectSummary> {
    const path = this.workspace
      ? await this.workspace.authorizeRead(inputPath)
      : resolve(inputPath);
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
      throw new PcbError(
        'CAPABILITY_UNAVAILABLE',
        version.stderr.trim() || 'kicad-cli is unavailable',
        'Run pcb doctor and configure a supported KiCad runtime.',
      );
    return {
      projectPath: path,
      projectName: basename(path, extname(path)),
      files,
      kicadVersion: version.stdout.trim(),
    };
  }

  runErc(path: string, failOn: CheckFailurePolicy = 'error'): Promise<CheckReport> {
    return this.runCheck('erc', path, failOn);
  }
  runDrc(path: string, failOn: CheckFailurePolicy = 'error'): Promise<CheckReport> {
    return this.runCheck('drc', path, failOn);
  }

  private async runCheck(
    kind: 'erc' | 'drc',
    inputPath: string,
    failOn: CheckFailurePolicy,
  ): Promise<CheckReport> {
    const source = this.workspace
      ? await this.workspace.authorizeRead(inputPath)
      : resolve(inputPath);
    await access(source);
    const output = resolve(tmpdir(), `pcb-${kind}-${randomUUID()}.json`);
    const area = kind === 'erc' ? 'sch' : 'pcb';
    try {
      const result = await this.runner.run(this.executable, [
        area,
        kind,
        '--format',
        'json',
        '--exit-code-violations',
        '--output',
        output,
        source,
      ]);
      let report: CheckReport;
      try {
        report = parseKicadCheckReport(kind, source, await readFile(output, 'utf8'), failOn);
      } catch (error) {
        if (result.exitCode !== 0)
          throw new PcbError(
            'EXTERNAL_TOOL_FAILED',
            result.stderr.trim() || `KiCad ${kind.toUpperCase()} failed without a valid report.`,
            undefined,
            { cause: error },
          );
        throw error;
      }
      return report;
    } finally {
      await rm(output, { force: true });
    }
  }
}

function parseMajor(version: string): number | null {
  const match = /^(\d+)/.exec(version);
  return match ? Number(match[1]) : null;
}

function libraryPaths(mode: 'native' | 'container'): RuntimeCapabilityReport['libraries'] {
  const environment = {
    symbols: process.env['KICAD9_SYMBOL_DIR'] ?? null,
    footprints: process.env['KICAD9_FOOTPRINT_DIR'] ?? null,
    templates: process.env['KICAD9_TEMPLATE_DIR'] ?? null,
    models3d: process.env['KICAD9_3DMODEL_DIR'] ?? null,
  };
  if (Object.values(environment).some(Boolean)) return { ...environment, source: 'environment' };
  if (mode === 'container')
    return {
      symbols: '/usr/share/kicad/symbols',
      footprints: '/usr/share/kicad/footprints',
      templates: '/usr/share/kicad/template',
      models3d: '/usr/share/kicad/3dmodels',
      source: 'convention',
    };
  return { ...environment, source: 'unknown' };
}
