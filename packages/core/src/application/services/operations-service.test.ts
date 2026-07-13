import { describe, expect, it, vi } from 'vitest';
import { OperationsService } from './operations-service.js';

const rootPackage = {
  name: 'pcb-design-platform',
  version: '0.1.0',
  private: true,
};
const cliPackage = {
  name: '@pcb/cli',
  version: '0.1.0',
  private: true,
  bin: { pcb: 'dist/main.js' },
};
const mcpPackage = {
  name: '@pcb/mcp-server',
  version: '0.1.0',
  private: true,
  bin: { 'pcb-mcp': 'dist/main.js' },
};
const releasePlan = {
  schemaVersion: '1.0',
  releaseId: 'pcb-cli-mcp-0-1-0',
  version: '0.1.0',
  sourceRevision: 'abc123',
  packages: [
    { name: '@pcb/cli', manifestPath: 'apps/cli/package.json', binary: 'pcb', platform: 'node20' },
    {
      name: '@pcb/mcp-server',
      manifestPath: 'apps/mcp-server/package.json',
      binary: 'pcb-mcp',
      platform: 'node22',
    },
  ],
  artifacts: [
    {
      id: 'cli-package',
      path: 'release/cli.tgz',
      kind: 'package',
      reproducible: true,
      signed: true,
    },
    {
      id: 'checksums',
      path: 'release/checksums.sha256',
      kind: 'checksum',
      reproducible: true,
      signed: true,
    },
    { id: 'sbom', path: 'release/sbom.spdx.json', kind: 'sbom', reproducible: true, signed: false },
    {
      id: 'provenance',
      path: 'release/provenance.intoto.jsonl',
      kind: 'provenance',
      reproducible: true,
      signed: true,
    },
  ],
  smokeTests: ['pcb --help', 'pcb-mcp --help'],
  rollback: { documented: true, procedurePath: 'docs/operations/releasing.md' },
  automation: {
    workflowPath: '.github/workflows/ci.yml',
    permissions: ['contents:read'],
    leastPrivileged: true,
  },
};

describe('OperationsService', () => {
  it('returns protocol-clean diagnostics with redacted environment values', async () => {
    const report = await createService().diagnostics({
      schemaVersion: '1.0',
      correlationId: 'corr-1',
      packageManifests: ['package.json', 'apps/cli/package.json', 'apps/mcp-server/package.json'],
      environmentKeys: ['HOME', 'NPM_TOKEN', 'CI'],
    });

    expect(report).toMatchObject({
      correlationId: 'corr-1',
      stdoutPolicy: 'mcp-stdio-protocol-clean',
      runtime: { cwd: '[redacted-workspace]' },
      packages: [
        expect.objectContaining({ name: '@pcb/cli', bins: ['pcb'] }),
        expect.objectContaining({ name: '@pcb/mcp-server', bins: ['pcb-mcp'] }),
        expect.objectContaining({ name: 'pcb-design-platform' }),
      ],
    });
    expect(report.environment).toEqual([
      { key: 'CI', value: '[set]', redacted: false },
      { key: 'HOME', value: '[redacted-path]', redacted: true },
      { key: 'NPM_TOKEN', value: '[redacted-secret]', redacted: true },
    ]);
    expect(JSON.stringify(report)).not.toContain('super-secret');
    expect(JSON.stringify(report)).not.toContain('/Users/example');
    expect(report.reportHash).toMatch(/^sha256:[a-f0-9]{64}$/);
  });

  it('validates a reproducible distribution release plan', async () => {
    const report = await createService({ 'release.yaml': releasePlan }).releasePlan('release.yaml');

    expect(report).toMatchObject({
      releaseId: 'pcb-cli-mcp-0-1-0',
      passed: true,
      reproducible: true,
      provenanceComplete: true,
      summary: { packages: 2, artifacts: 4, smokeTests: 2, failed: 0 },
    });
  });

  it('fails release plans with broad automation permissions', async () => {
    const report = await createService({
      'release.yaml': {
        ...releasePlan,
        automation: { ...releasePlan.automation, permissions: ['contents:write'] },
      },
    }).releasePlan('release.yaml');

    expect(report.passed).toBe(false);
    expect(report.findings).toEqual([
      expect.objectContaining({ code: 'DISTRIBUTION_RELEASE_PERMISSION_TOO_BROAD' }),
    ]);
  });
});

function createService(documents: Record<string, unknown> = {}) {
  const allDocuments: Record<string, unknown> = {
    'package.json': rootPackage,
    'apps/cli/package.json': cliPackage,
    'apps/mcp-server/package.json': mcpPackage,
    ...documents,
  };
  const paths = new Set([
    'apps/cli/package.json',
    'apps/mcp-server/package.json',
    'release/cli.tgz',
    'release/checksums.sha256',
    'release/sbom.spdx.json',
    'release/provenance.intoto.jsonl',
    'docs/operations/releasing.md',
    '.github/workflows/ci.yml',
  ]);
  return new OperationsService(
    { load: vi.fn((path: string) => Promise.resolve(allDocuments[path])) },
    {
      readText: vi.fn(),
      exists: vi.fn((path: string) => Promise.resolve(paths.has(path))),
    },
    { HOME: '/Users/example', NPM_TOKEN: 'super-secret', CI: 'true' },
  );
}
