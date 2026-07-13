import { describe, expect, it, vi } from 'vitest';
import { LifecycleReadinessService } from './lifecycle-readiness-service.js';

const stages = [
  ['requirements', 'pcb requirements validate spec.yaml', 'validate_design_specification'],
  ['architecture', 'pcb architecture plan spec.yaml', 'generate_system_plan'],
  ['knowledge', 'pcb knowledge list', 'list_engineering_knowledge'],
  ['libraries', 'pcb library validate lib.yaml', 'validate_library_asset'],
  ['components', 'pcb component inspect component.yaml', 'inspect_component_record'],
  ['schematic', 'pcb schematic inspect design.kicad_sch', 'inspect_schematic'],
  ['erc', 'pcb check engineering-erc design.kicad_sch', 'run_engineering_erc'],
  ['connectivity', 'pcb schematic netlist design.kicad_sch', 'get_schematic_netlist'],
  ['board', 'pcb board inspect board.kicad_pcb', 'inspect_board_geometry'],
  [
    'placement',
    'pcb board placement analyze board.kicad_pcb --profile placement.yaml',
    'analyze_component_placement',
  ],
  ['routing', 'pcb board rules board.kicad_pcb routing.yaml', 'synthesize_board_rules'],
  [
    'drc',
    'pcb check manufacturing-drc board.kicad_pcb --profile drc.yaml',
    'run_manufacturing_drc',
  ],
  [
    'mechanical',
    'pcb mechanical review board.kicad_pcb --profile mech.yaml --output artifacts/mech',
    'review_board_mechanics_3d',
  ],
  [
    'manufacturing',
    'pcb manufacturing export board.kicad_pcb --policy export.yaml --output artifacts/mfg',
    'export_manufacturing_package',
  ],
  [
    'editing',
    'pcb transaction apply edit.yaml --approve sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa --approved-by qa',
    'apply_edit_transaction',
  ],
  ['quality', 'pcb quality fixture-matrix matrix.yaml', 'validate_quality_fixture_matrix'],
  ['security', 'pcb security harden threat.yaml', 'validate_security_hardening'],
  ['operations', 'pcb ops diagnostics', 'collect_operations_diagnostics'],
  ['distribution', 'pcb ops release-plan release.yaml', 'validate_distribution_release_plan'],
  ['mcp', 'pcb mcp surface', 'get_mcp_surface'],
] as const;

const manifest = {
  schemaVersion: '1.0',
  sourceRevision: 'lifecycle-v1',
  referenceDesignPath: 'reference.yaml',
  fixtureMatrixPath: 'matrix.yaml',
  performanceBudgetsPath: 'perf.yaml',
  securityHardeningPath: 'threat.yaml',
  distributionReleasePlanPath: 'release.yaml',
  handbookPath: 'docs/handbook.md',
  manualFileSurgery: false,
  completionCriteria: {
    cliLifecycleAvailable: true,
    mcpSafeOperationsAvailable: true,
    realKiCadFixturesPass: true,
    referenceDesignComplete: true,
    documentationComplete: true,
    releaseMatrixPassed: true,
  },
  releaseMatrix: [
    {
      id: 'node20-kicad90-linux',
      platform: 'linux-container',
      node: '20.x',
      kicad: '9.0.7',
      status: 'passed',
      evidencePath: 'matrix.yaml',
    },
  ],
  stages: stages.map(([id, command, tool]) => ({
    id,
    title: id,
    effect: ['mechanical', 'manufacturing', 'editing'].includes(id)
      ? 'workspace-write'
      : 'read-only',
    cliCommands: [command],
    mcpTools: [tool],
    evidence: [{ path: `${id}.yaml`, purpose: `${id} evidence` }],
    ...(['mechanical', 'manufacturing', 'editing'].includes(id)
      ? {
          safetyControls: [
            'preview',
            'approval',
            'atomic-apply',
            'validation',
            'audit',
            'rollback',
          ],
        }
      : {}),
  })),
};

describe('LifecycleReadinessService', () => {
  it('validates end-to-end lifecycle coverage', async () => {
    const report = await createService().validate('lifecycle.yaml');

    expect(report).toMatchObject({
      sourceRevision: 'lifecycle-v1',
      passed: true,
      summary: {
        stagesChecked: 20,
        releaseTargetsChecked: 1,
        failed: 0,
      },
    });
    expect(report.stageCoverage.map((stage) => stage.id)).toContain('schematic');
    expect(report.reportHash).toMatch(/^sha256:[a-f0-9]{64}$/);
  });

  it('fails when declared evidence is missing', async () => {
    const report = await createService(new Set(['reference.yaml'])).validate('lifecycle.yaml');

    expect(report.passed).toBe(false);
    expect(report.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'LIFECYCLE_EVIDENCE_MISSING',
          reference: 'matrix.yaml',
        }),
      ]),
    );
  });

  it('rejects manifests that omit a lifecycle stage', async () => {
    const service = createService(undefined, {
      ...manifest,
      stages: manifest.stages.filter((stage) => stage.id !== 'mcp'),
    });

    await expect(service.validate('lifecycle.yaml')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
  });
});

function createService(
  existingPaths = new Set([
    'reference.yaml',
    'matrix.yaml',
    'perf.yaml',
    'threat.yaml',
    'release.yaml',
    'docs/handbook.md',
    ...stages.map(([id]) => `${id}.yaml`),
  ]),
  document = manifest,
) {
  return new LifecycleReadinessService(
    { load: vi.fn(() => Promise.resolve(document)) },
    {
      readText: vi.fn(),
      exists: vi.fn((path: string) => Promise.resolve(existingPaths.has(path))),
    },
  );
}
