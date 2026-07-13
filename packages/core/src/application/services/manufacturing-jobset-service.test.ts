import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ManufacturingExportManifest, ManufacturingJobset } from '@pcb/contracts';
import { ManufacturingJobsetService } from './manufacturing-jobset-service.js';

const jobset: ManufacturingJobset = {
  schemaVersion: '1.0',
  name: 'factory-release',
  sourceRevision: 'abc123',
  jobs: [
    {
      id: 'main',
      kind: 'manufacturing-export',
      boardPath: 'boards/main.kicad_pcb',
      policyPath: 'policies/fab.yaml',
      outputDirectory: 'artifacts/main',
      schematicPath: 'schematics/main.kicad_sch',
      enabled: true,
    },
  ],
  release: {
    outputDirectory: 'releases/factory',
    signing: { mode: 'hash-only', signer: 'ci' },
  },
};

describe('ManufacturingJobsetService', () => {
  it('rejects unknown job kinds before execution', async () => {
    const service = createService({
      jobset: {
        ...jobset,
        jobs: [{ ...jobset.jobs[0]!, kind: 'zip-export' }],
      },
    });

    await expect(service.plan('jobset.yaml')).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });

  it('retains partial failures and continues through the jobset', async () => {
    const exportPackage = vi.fn((_board, _policy, output: string) => {
      if (output.includes('bad')) throw new Error('KiCad export failed');
      return Promise.resolve(exportManifest({ outputDirectory: output }));
    });
    const service = createService({
      jobset: {
        ...jobset,
        jobs: [
          { ...jobset.jobs[0]!, id: 'bad', outputDirectory: 'artifacts/bad' },
          { ...jobset.jobs[0]!, id: 'good', outputDirectory: 'artifacts/good' },
        ],
      },
      exportPackage,
    });

    const result = await service.run('jobset.yaml');

    expect(result.passed).toBe(false);
    expect(result.partialFailuresRetained).toBe(true);
    expect(result.jobs.map((job) => [job.id, job.status])).toEqual([
      ['bad', 'failed'],
      ['good', 'passed'],
    ]);
    expect(exportPackage).toHaveBeenCalledTimes(2);
  });

  it('blocks release bundle creation when any job fails', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    const service = createService({
      exportPackage: vi.fn(() => Promise.reject(new Error('export failed'))),
      writeText,
    });

    const release = await service.bundle('jobset.yaml');

    expect(release.released).toBe(false);
    expect(release.blockers).toContain('One or more jobset jobs failed.');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('writes a signed release bundle after manifests and artifacts verify', async () => {
    const manifest = exportManifest({ outputDirectory: 'artifacts/main' });
    const writeText = vi.fn(() => Promise.resolve());
    const service = createService({
      exportPackage: vi.fn(() => Promise.resolve(manifest)),
      manifest,
      exists: vi.fn(() => Promise.resolve(true)),
      writeText,
    });

    const release = await service.bundle('jobset.yaml');

    expect(release.released).toBe(true);
    expect(release.artifacts).toEqual([
      expect.objectContaining({
        jobId: 'main',
        sourcePath: 'artifacts/main/bom.csv',
        sha256: manifest.artifacts[0]!.sha256,
      }),
    ]);
    expect(release.signing).toMatchObject({ mode: 'hash-only', signer: 'ci' });
    expect(writeText).toHaveBeenCalledWith(
      'releases/factory/release-manifest.json',
      expect.stringContaining('"released": true'),
    );
    expect(writeText).toHaveBeenCalledWith(
      'releases/factory/checksums.sha256',
      expect.stringContaining('artifacts/main/bom.csv'),
    );
    expect(writeText).toHaveBeenCalledWith(
      'releases/factory/signature.txt',
      expect.stringMatching(/^sha256:[a-f0-9]{64}\n$/),
    );
  });
});

function createService(
  options: {
    jobset?: unknown;
    manifest?: ManufacturingExportManifest;
    exportPackage?: (
      boardPath: string,
      policyPath: string,
      outputDirectory: string,
      schematicPath?: string,
    ) => Promise<ManufacturingExportManifest>;
    exists?: (path: string) => Promise<boolean>;
    writeText?: (path: string, content: string) => Promise<void>;
  } = {},
) {
  const manifest = options.manifest ?? exportManifest({ outputDirectory: 'artifacts/main' });
  return new ManufacturingJobsetService(
    {
      load: vi.fn((path: string) => {
        if (path === 'jobset.yaml') return Promise.resolve(options.jobset ?? jobset);
        if (path.endsWith('manifest.json')) return Promise.resolve(manifest);
        throw new Error(`unexpected document load: ${path}`);
      }),
    },
    {
      export: options.exportPackage ?? vi.fn(() => Promise.resolve(manifest)),
    } as never,
    {
      readText: vi.fn(),
      exists: options.exists ?? vi.fn(() => Promise.resolve(true)),
    },
    {
      writeText: options.writeText ?? vi.fn(() => Promise.resolve()),
    },
  );
}

function exportManifest(input: { outputDirectory: string }): ManufacturingExportManifest {
  const base = {
    schemaVersion: '1.0' as const,
    policy: 'factory',
    source: {
      boardPath: 'boards/main.kicad_pcb',
      boardHash: `sha256:${'a'.repeat(64)}`,
      schematicPath: 'schematics/main.kicad_sch',
      schematicHash: `sha256:${'b'.repeat(64)}`,
    },
    tool: { name: 'kicad-cli' as const, version: '9.0.7' },
    settings: {
      units: 'mm' as const,
      zeroSuppression: 'decimal' as const,
      gerberLayers: ['F.Cu'],
      volatileMetadata: 'canonical-epoch' as const,
    },
    outputDirectory: input.outputDirectory,
    artifacts: [
      {
        kind: 'bom' as const,
        path: 'bom.csv',
        sha256: `sha256:${'c'.repeat(64)}`,
        bytes: 32,
        mediaType: 'text/csv',
        validator: 'bom-v1',
      },
    ],
    findings: [],
    passed: true,
  };
  return { ...base, manifestHash: `sha256:${hash(canonical(base))}` };
}

function hash(value: string): string {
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
