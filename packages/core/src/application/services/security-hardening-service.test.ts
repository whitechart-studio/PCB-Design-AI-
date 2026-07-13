import { describe, expect, it, vi } from 'vitest';
import { SecurityHardeningService } from './security-hardening-service.js';

const model = {
  schemaVersion: '1.0',
  sourceRevision: 'security-v1',
  remoteMcpEnabled: false,
  browserGui: {
    composeService: 'kicad-gui',
    url: 'http://127.0.0.1:6080',
    localOnly: true,
    remoteAccessRequiresAuth: true,
  },
  ipc: {
    tokenOutputPolicy: 'fingerprint-only',
    multipleInstanceSelection: 'explicit',
  },
  containers: [
    {
      service: 'kicad',
      composePath: 'infra/docker/compose.yaml',
      dockerfilePath: 'infra/docker/kicad/Dockerfile',
      networkMode: 'none',
      noNewPrivileges: true,
      publicPorts: [],
    },
    {
      service: 'kicad-gui',
      composePath: 'infra/docker/compose.yaml',
      dockerfilePath: 'infra/docker/kicad-gui/Dockerfile',
      networkMode: 'localhost-only',
      noNewPrivileges: true,
      publicPorts: [],
    },
  ],
  releasePlanPath: 'fixtures/distribution/release-plan.v1.yaml',
  abuseCases: [
    ['untrusted-file', 'Untrusted PCB file path traversal'],
    ['subprocess', 'Subprocess argument injection'],
    ['container', 'Container public GUI port'],
    ['mcp-client', 'Remote MCP client without auth'],
    ['ipc-token', 'IPC token leakage'],
    ['supply-chain', 'Supply chain artifact tamper'],
  ].map(([id, threat]) => ({
    id,
    threat,
    mitigation: 'mitigation',
    test: 'test.ts',
  })),
};
const releasePlan = {
  schemaVersion: '1.0',
  releaseId: 'release-test',
  version: '0.1.0',
  sourceRevision: 'release-v1',
  packages: [
    { name: '@pcb/cli', manifestPath: 'apps/cli/package.json', binary: 'pcb', platform: 'node20' },
  ],
  artifacts: [
    { id: 'pkg', path: 'release/pkg.tgz', kind: 'package', reproducible: true, signed: true },
    {
      id: 'image',
      path: 'release/image.txt',
      kind: 'container-image',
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

describe('SecurityHardeningService', () => {
  it('passes a local-only browser GUI and supply-chain threat model', async () => {
    const report = await createService({ 'security.yaml': model }).validate('security.yaml');

    expect(report).toMatchObject({
      passed: true,
      remoteMcpEnabled: false,
      summary: { abuseCases: 6, containers: 2, failed: 0 },
    });
    expect(report.reportHash).toMatch(/^sha256:[a-f0-9]{64}$/);
  });

  it('rejects public browser GUI exposure', async () => {
    const report = await createService({
      'security.yaml': {
        ...model,
        containers: [
          model.containers[0],
          { ...model.containers[1], publicPorts: ['0.0.0.0:6080:6080'] },
        ],
      },
    }).validate('security.yaml');

    expect(report.passed).toBe(false);
    expect(report.findings).toEqual([
      expect.objectContaining({ code: 'SECURITY_PUBLIC_CONTAINER_PORT' }),
    ]);
  });

  it('requires release-plan checksum, SBOM, provenance, and container evidence', async () => {
    const report = await createService({
      'security.yaml': model,
      'fixtures/distribution/release-plan.v1.yaml': {
        ...releasePlan,
        artifacts: releasePlan.artifacts.filter((artifact) => artifact.kind !== 'sbom'),
      },
    }).validate('security.yaml');

    expect(report.passed).toBe(false);
    expect(report.findings).toEqual([
      expect.objectContaining({ code: 'SECURITY_RELEASE_PLAN_INVALID' }),
    ]);
  });

  it('rejects remote MCP being enabled at schema boundary', async () => {
    const service = createService({ 'security.yaml': { ...model, remoteMcpEnabled: true } });

    await expect(service.validate('security.yaml')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
  });
});

function createService(documents: Record<string, unknown>) {
  const allDocuments: Record<string, unknown> = {
    'fixtures/distribution/release-plan.v1.yaml': releasePlan,
    ...documents,
  };
  const existing = new Set([
    'infra/docker/compose.yaml',
    'infra/docker/kicad/Dockerfile',
    'infra/docker/kicad-gui/Dockerfile',
    'fixtures/distribution/release-plan.v1.yaml',
  ]);
  return new SecurityHardeningService(
    { load: vi.fn((path: string) => Promise.resolve(allDocuments[path])) },
    {
      readText: vi.fn(),
      exists: vi.fn((path: string) => Promise.resolve(existing.has(path))),
    },
  );
}
