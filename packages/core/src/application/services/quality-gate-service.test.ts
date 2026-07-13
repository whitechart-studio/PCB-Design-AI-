import { describe, expect, it, vi } from 'vitest';
import { QualityGateService } from './quality-gate-service.js';

const matrix = {
  schemaVersion: '1.0',
  sourceRevision: 'rev1',
  docker: {
    image: `pcb/kicad@sha256:${'a'.repeat(64)}`,
    composeFile: 'infra/docker/compose.yaml',
    reproducible: true,
  },
  fixtures: [
    {
      id: 'board',
      kicadVersion: '9.0.7',
      platform: 'container',
      kind: 'board',
      path: 'fixtures/board.kicad_pcb',
      expectation: 'valid',
      license: { spdx: 'Apache-2.0', source: 'repo-authored', reviewedBy: 'quality' },
      regeneration: { command: 'pcb board inspect fixtures/board.kicad_pcb', requiresReview: true },
      driftChecks: ['pcb board inspect fixtures/board.kicad_pcb'],
    },
  ],
};

const reference = {
  schemaVersion: '1.0',
  name: 'controller',
  sourceRevision: 'rev1',
  specificationPath: 'spec.yaml',
  manualFileSurgery: false,
  stages: [
    'specification',
    'knowledge',
    'schematic',
    'erc',
    'layout',
    'drc',
    'mechanical',
    'manufacturing',
  ].map((id) => ({
    id,
    command: `pcb ${id}`,
    evidencePath: `evidence/${id}.json`,
  })),
  finalPackagePath: 'release/manifest.json',
  traceabilityReportPath: 'release/traceability.md',
};

const performance = {
  schemaVersion: '1.0',
  sourceRevision: 'rev1',
  environment: {
    node: '>=20.12',
    platform: 'ci-linux',
    fixtureScale: 'large',
    fixturePath: 'fixtures/board.kicad_pcb',
  },
  budgets: [
    { id: 'parse-board', operation: 'parse-board', maxDurationMs: 100, maxMemoryMb: 128 },
    { id: 'cancel', operation: 'cancellation', maxDurationMs: 50, maxMemoryMb: 128 },
  ],
  latestResults: [
    { budgetId: 'parse-board', durationMs: 80, memoryMb: 96 },
    { budgetId: 'cancel', durationMs: 20, memoryMb: 64, cancelledWithinMs: 30 },
  ],
};

describe('QualityGateService', () => {
  it('validates a reviewed KiCad fixture matrix', async () => {
    const report = await createService({ 'matrix.yaml': matrix }).fixtureMatrix('matrix.yaml');

    expect(report).toMatchObject({
      gate: 'fixture-matrix',
      passed: true,
      summary: { checked: 1, failed: 0 },
    });
    expect(report.reportHash).toMatch(/^sha256:[a-f0-9]{64}$/);
  });

  it('fails fixture matrix validation when evidence is missing', async () => {
    const report = await createService({ 'matrix.yaml': matrix }, [
      'infra/docker/compose.yaml',
    ]).fixtureMatrix('matrix.yaml');

    expect(report.passed).toBe(false);
    expect(report.findings).toEqual([
      expect.objectContaining({
        code: 'QUALITY_FIXTURE_MISSING',
        reference: 'fixtures/board.kicad_pcb',
      }),
    ]);
  });

  it('rejects fixture matrices without a digest-pinned container image', async () => {
    const service = createService({
      'matrix.yaml': {
        ...matrix,
        docker: { ...matrix.docker, image: 'pcb/kicad:9.0.7' },
      },
    });

    await expect(service.fixtureMatrix('matrix.yaml')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
  });

  it('requires every reference design lifecycle stage', async () => {
    const service = createService({
      'reference.yaml': { ...reference, stages: reference.stages.slice(0, 3) },
    });

    await expect(service.referenceDesign('reference.yaml')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
  });

  it('fails performance budgets on duration, memory, and cancellation regressions', async () => {
    const report = await createService({
      'perf.yaml': {
        ...performance,
        latestResults: [
          { budgetId: 'parse-board', durationMs: 120, memoryMb: 160 },
          { budgetId: 'cancel', durationMs: 20, memoryMb: 64, cancelledWithinMs: 70 },
        ],
      },
    }).performanceBudgets('perf.yaml');

    expect(report.passed).toBe(false);
    expect(report.findings.map((finding) => finding.code)).toEqual([
      'QUALITY_CANCELLATION_REGRESSION',
      'QUALITY_PERFORMANCE_DURATION_REGRESSION',
      'QUALITY_PERFORMANCE_MEMORY_REGRESSION',
    ]);
  });
});

function createService(
  documents: Record<string, unknown>,
  existingPaths: string[] = [
    'infra/docker/compose.yaml',
    'fixtures/board.kicad_pcb',
    'spec.yaml',
    'release/manifest.json',
    'release/traceability.md',
    ...reference.stages.map((stage) => stage.evidencePath),
  ],
) {
  const existing = new Set(existingPaths);
  return new QualityGateService(
    {
      load: vi.fn((path: string) => Promise.resolve(documents[path])),
    },
    {
      readText: vi.fn(),
      exists: vi.fn((path: string) => Promise.resolve(existing.has(path))),
    },
  );
}
