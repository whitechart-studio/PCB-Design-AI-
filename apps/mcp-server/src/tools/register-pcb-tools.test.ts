import { describe, expect, it, vi } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { MCP_MAX_TEXT_BYTES, mcpToolSurface } from '@pcb/contracts';
import { registerPcbTools } from './register-pcb-tools.js';

type RegisteredTool = {
  config: {
    inputSchema?: unknown;
    description?: string;
    annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean };
  };
  handler: (
    input: Record<string, unknown>,
    extra?: {
      _meta?: { progressToken?: string | number };
      sendNotification: (notification: unknown) => Promise<void>;
    },
  ) => Promise<{ content: Array<{ text: string }> }>;
};

describe('registerPcbTools', () => {
  it('exposes agent-safe schematic tools that call core services', async () => {
    const tools = new Map<string, RegisteredTool>();
    const server = {
      registerTool: (
        name: string,
        config: RegisteredTool['config'],
        handler: RegisteredTool['handler'],
      ) => {
        tools.set(name, { config, handler });
      },
    } as unknown as McpServer;
    const writeKicad = vi.fn().mockResolvedValue({
      schemaVersion: '1.0',
      intentId: 'intent:test',
      rootPath: 'artifacts/main.kicad_sch',
      writtenFiles: ['artifacts/main.kicad_sch'],
      deterministic: true,
    });
    const validateGenerated = vi.fn().mockResolvedValue({
      schemaVersion: '1.0',
      intentId: 'intent:test',
      valid: true,
      artifacts: [],
    });
    const inspectPcbReadiness = vi.fn().mockResolvedValue({
      schemaVersion: '1.0',
      intentId: 'intent:test',
      passed: true,
    });
    const learnReferencePattern = vi.fn().mockResolvedValue({
      schemaVersion: '1.0',
      id: 'pattern:reference:test',
      sourcePath: 'reference.kicad_sch',
      sourceHash: `sha256:${'c'.repeat(64)}`,
      title: 'reference',
      counts: {},
      hierarchy: {},
      componentFamilies: [],
      netDomains: [],
      findings: [],
    });

    registerPcbTools(
      server,
      service({
        discoverCapabilities: {},
        inspectProject: { data: 'x'.repeat(MCP_MAX_TEXT_BYTES) },
      }),
      service({ catalog: {} }),
      service({
        list: { schemaVersion: '1.0', bundles: [] },
        inspect: { id: 'bundle:test' },
        inspectPattern: {
          schemaVersion: '1.0',
          bundle: { id: 'bundle:test', version: '1.0.0' },
          pattern: { id: 'pattern:buck-regulator' },
          findings: [],
        },
        sources: { schemaVersion: '1.0', sources: [] },
        diff: { schemaVersion: '1.0', breaking: false },
        update: { schemaVersion: '1.0', approved: false, installed: false },
        impact: { schemaVersion: '1.0', affectedComponentIds: [] },
      }),
      service({ validateSpecification: {}, resolvePolicy: {} }),
      service({ generate: {} }),
      service({ validate: {} }),
      service({ inspect: {}, eligibility: {}, registry: {} }),
      service({
        capabilities: { schemaVersion: '1.0' },
        plan: { schemaVersion: '1.0', ready: true },
      }),
      service({
        inspectSymbol: { id: 'symbol:r' },
        inspectIntelligence: { schemaVersion: '1.0', symbolId: 'symbol:r' },
        learnReferencePattern,
        searchReferencePatterns: { schemaVersion: '1.0', query: 'driver', patterns: [] },
        inspectReferencePattern: { schemaVersion: '1.0', id: 'pattern:reference:test' },
      }),
      service({
        resolveIntent: { schemaVersion: '1.0', valid: true, components: [], findings: [] },
      }),
      service({ validate: { schemaVersion: '1.0', valid: true, findings: [] } }),
      service({ resolve: { schemaVersion: '1.0', status: 'resolved', references: [] } }),
      service({ draft: { schemaVersion: '1.0', patternId: 'pull-up' } }),
      service({
        analyze: { schemaVersion: '1.0', intentId: 'intent:test', status: 'passed' },
        propose: { schemaVersion: '1.0', intentId: 'intent:test', status: 'no-change' },
        previewRepairs: {
          schemaVersion: '1.0',
          intentId: 'intent:test',
          status: 'ready',
        },
        applyRepairs: {
          schemaVersion: '1.0',
          intentId: 'intent:test',
          status: 'written',
        },
      }),
      { writeKicad, previewKicad: vi.fn().mockResolvedValue({ schemaVersion: '1.0' }) } as never,
      service({
        validate: validateGenerated,
        readManifest: { schemaVersion: '1.0' },
        inspectPcbReadiness,
      }),
      service({
        discover: { schemaVersion: '1.0', instances: [] },
        preview: { schemaVersion: '1.0', transactionId: 'edit:test' },
        apply: { schemaVersion: '1.0', transactionId: 'edit:test', validationPassed: true },
      }),
      service({ inspect: {}, netlist: {}, summary: {}, hierarchy: { schemaVersion: '1.0' } }),
      service({ run: {} }),
      service({ rank: {} }),
      service({ inspect: {}, mechanical: {}, stackup: {} }),
      service({ synthesize: {} }),
      service({ validate: { schemaVersion: '1.0', passed: true } }),
      service({ run: {} }),
      service({ analyze: {} }),
      service({ export: {} }),
      service({ plan: {}, run: {}, bundle: {} }),
      service({ review: {} }),
      service({
        diagnostics: { schemaVersion: '1.0', correlationId: 'test' },
        releasePlan: { schemaVersion: '1.0', releaseId: 'test', passed: true },
      }),
      service({ analyze: {}, propose: {} }),
      service({
        surface: { schemaVersion: '1.0' },
        open: { schemaVersion: '1.0', sessionId: 'test' },
      }),
      service({
        fixtureMatrix: { schemaVersion: '1.0', gate: 'fixture-matrix', passed: true },
        referenceDesign: { schemaVersion: '1.0', gate: 'reference-design', passed: true },
        performanceBudgets: { schemaVersion: '1.0', gate: 'performance-budgets', passed: true },
      }),
      service({ diff: { schemaVersion: '1.0', summary: { added: 0, removed: 0, changed: 0 } } }),
      service({
        preview: { schemaVersion: '1.0', planHash: `sha256:${'a'.repeat(64)}` },
        apply: { schemaVersion: '1.0', status: 'committed' },
        recover: { schemaVersion: '1.0', action: 'none' },
      }),
      service({
        discover: { schemaVersion: '1.0', instances: [], tokenRedacted: true },
        execute: { schemaVersion: '1.0', operation: 'get-version' },
      }),
      service({
        validate: { schemaVersion: '1.0', sourceRevision: 'lifecycle-v1', passed: true },
      }),
    );

    expect([...tools.keys()]).toEqual(
      expect.arrayContaining([
        'list_bundles',
        'inspect_bundle_pattern',
        'diff_design_revisions',
        'inspect_component_knowledge',
        'inspect_component_intelligence',
        'learn_reference_schematic_pattern',
        'search_reference_schematic_patterns',
        'inspect_reference_schematic_pattern',
        'list_bundle_sources',
        'diff_bundles',
        'update_bundle',
        'analyze_bundle_impact',
        'plan_schematic_generation',
        'resolve_schematic_reference',
        'resolve_schematic_symbols',
        'analyze_schematic_qa',
        'propose_schematic_qa_fixes',
        'preview_schematic_qa_repairs',
        'apply_schematic_qa_repairs',
        'draft_schematic_intent',
        'validate_schematic_intent',
        'preview_kicad_schematic',
        'write_kicad_schematic_preview',
        'validate_generated_schematic',
        'read_generated_schematic_artifacts',
        'inspect_schematic_pcb_readiness',
        'report_schematic_hierarchy',
        'analyze_component_placement',
        'propose_component_placement',
        'plan_manufacturing_jobset',
        'run_manufacturing_jobset',
        'bundle_manufacturing_release',
        'validate_quality_fixture_matrix',
        'validate_reference_design_workflow',
        'check_performance_budgets',
        'validate_lifecycle_readiness',
        'collect_operations_diagnostics',
        'validate_distribution_release_plan',
        'validate_security_hardening',
        'discover_kicad_ipc_instances',
        'preview_guarded_edit',
        'apply_guarded_edit',
        'preview_edit_transaction',
        'apply_edit_transaction',
        'recover_edit_transaction',
        'discover_kicad_ipc',
        'query_kicad_ipc',
      ]),
    );
    expect(tools.get('write_kicad_schematic_preview')?.config.inputSchema).toBeDefined();
    expect(tools.get('validate_generated_schematic')?.config.inputSchema).toBeDefined();
    expect(tools.get('resolve_schematic_symbols')?.config.inputSchema).toBeDefined();
    expect(tools.get('learn_reference_schematic_pattern')?.config.inputSchema).toBeDefined();
    expect([...tools.keys()].sort()).toEqual(mcpToolSurface.map((item) => item.name).sort());
    for (const descriptor of mcpToolSurface) {
      const config = tools.get(descriptor.name)?.config;
      expect(config?.description).toContain(descriptor.description);
      expect(config?.annotations).toMatchObject({
        readOnlyHint: descriptor.effect === 'read-only',
        destructiveHint: false,
        openWorldHint: false,
      });
    }

    const sendNotification = vi.fn().mockResolvedValue(undefined);
    await tools.get('write_kicad_schematic_preview')!.handler(
      {
        intentPath: 'intent.yaml',
        outputDirectory: 'artifacts/preview',
        production: true,
      },
      { _meta: { progressToken: 'write-1' }, sendNotification },
    );
    expect(writeKicad).toHaveBeenCalledWith('intent.yaml', 'artifacts/preview', {
      production: true,
    });
    expect(sendNotification).toHaveBeenNthCalledWith(1, {
      method: 'notifications/progress',
      params: {
        progressToken: 'write-1',
        progress: 0,
        total: 1,
        message: 'Operation started',
      },
    });
    expect(sendNotification).toHaveBeenNthCalledWith(2, {
      method: 'notifications/progress',
      params: {
        progressToken: 'write-1',
        progress: 1,
        total: 1,
        message: 'Operation completed',
      },
    });
    await tools
      .get('learn_reference_schematic_pattern')!
      .handler(
        { schematicPath: 'reference.kicad_sch' },
        { _meta: { progressToken: 'learn-1' }, sendNotification },
      );
    expect(learnReferencePattern).toHaveBeenCalledWith('reference.kicad_sch');
    await tools.get('search_reference_schematic_patterns')!.handler({ query: 'driver' });
    await tools
      .get('inspect_reference_schematic_pattern')!
      .handler({ patternId: 'pattern:reference:test' });

    await tools.get('validate_generated_schematic')!.handler({
      intentPath: 'intent.yaml',
      schematicPath: 'artifacts/preview/main.kicad_sch',
      artifactsDirectory: 'artifacts/review',
    });
    expect(validateGenerated).toHaveBeenCalledWith(
      'intent.yaml',
      'artifacts/preview/main.kicad_sch',
      'artifacts/review',
    );
    await tools.get('resolve_schematic_symbols')!.handler({ intentPath: 'intent.yaml' });
    await tools.get('inspect_schematic_pcb_readiness')!.handler({
      intentPath: 'intent.yaml',
      schematicPath: 'artifacts/preview/main.kicad_sch',
    });
    expect(inspectPcbReadiness).toHaveBeenCalledWith(
      'intent.yaml',
      'artifacts/preview/main.kicad_sch',
    );
    await expect(
      tools.get('inspect_project')!.handler({ path: 'large.kicad_pro' }),
    ).rejects.toMatchObject({
      code: 'OUTPUT_LIMIT_EXCEEDED',
    });
  });
});

function service(values: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      typeof value === 'function' ? value : vi.fn().mockResolvedValue(value),
    ]),
  ) as never;
}
