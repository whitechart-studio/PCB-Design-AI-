import { z } from 'zod';

export const MCP_MAX_TEXT_BYTES = 262_144;
export const MCP_MAX_BINARY_BYTES = 1_073_741_824;

const readOnlyTools = [
  'discover_capabilities',
  'diff_design_revisions',
  'discover_kicad_ipc_instances',
  'preview_guarded_edit',
  'inspect_project',
  'run_erc',
  'run_drc',
  'list_engineering_knowledge',
  'list_bundles',
  'inspect_bundle',
  'inspect_bundle_pattern',
  'list_bundle_sources',
  'diff_bundles',
  'analyze_bundle_impact',
  'validate_design_specification',
  'resolve_engineering_policy',
  'generate_system_plan',
  'validate_library_asset',
  'inspect_component_record',
  'check_component_eligibility',
  'list_library_governance',
  'rank_component_candidates',
  'get_schematic_developer_capabilities',
  'plan_schematic_generation',
  'inspect_component_knowledge',
  'inspect_component_intelligence',
  'search_reference_schematic_patterns',
  'inspect_reference_schematic_pattern',
  'resolve_schematic_reference',
  'resolve_schematic_symbols',
  'analyze_schematic_qa',
  'propose_schematic_qa_fixes',
  'preview_schematic_qa_repairs',
  'draft_schematic_intent',
  'validate_schematic_intent',
  'preview_kicad_schematic',
  'read_generated_schematic_artifacts',
  'inspect_schematic_pcb_readiness',
  'inspect_schematic',
  'get_schematic_netlist',
  'summarize_schematic',
  'report_schematic_hierarchy',
  'run_engineering_erc',
  'inspect_board_geometry',
  'analyze_board_mechanics',
  'analyze_board_stackup',
  'synthesize_board_rules',
  'run_manufacturing_drc',
  'analyze_board_signals',
  'analyze_component_placement',
  'propose_component_placement',
  'plan_manufacturing_jobset',
  'validate_quality_fixture_matrix',
  'validate_reference_design_workflow',
  'check_performance_budgets',
  'validate_lifecycle_readiness',
  'collect_operations_diagnostics',
  'validate_distribution_release_plan',
  'validate_security_hardening',
  'preview_edit_transaction',
  'discover_kicad_ipc',
  'query_kicad_ipc',
] as const;
const artifactWriteTools = [
  'update_bundle',
  'learn_reference_schematic_pattern',
  'write_kicad_schematic_preview',
  'validate_generated_schematic',
  'export_manufacturing_package',
  'run_manufacturing_jobset',
  'bundle_manufacturing_release',
  'apply_guarded_edit',
  'apply_schematic_qa_repairs',
  'review_board_mechanics_3d',
  'apply_edit_transaction',
  'recover_edit_transaction',
] as const;

export const mcpToolSurface = [
  ...readOnlyTools.map((name) => ({
    name,
    effect: 'read-only' as const,
    description: 'Read-only: does not modify workspace or external state.',
    maximumOutputBytes: MCP_MAX_TEXT_BYTES,
  })),
  ...artifactWriteTools.map((name) => ({
    name,
    effect: 'workspace-write' as const,
    description:
      'Workspace write: may create validated files only inside approved workspace roots.',
    maximumOutputBytes: MCP_MAX_TEXT_BYTES,
  })),
  {
    name: 'get_mcp_surface',
    effect: 'read-only' as const,
    description: 'Read-only: returns the versioned MCP capability and side-effect catalog.',
    maximumOutputBytes: MCP_MAX_TEXT_BYTES,
  },
  {
    name: 'open_project_session',
    effect: 'session-state' as const,
    description:
      'Session state only: validates and activates a read-only workspace resource manifest.',
    maximumOutputBytes: MCP_MAX_TEXT_BYTES,
  },
].sort((a, b) => a.name.localeCompare(b.name));

export const mcpSurfaceSchema = z.object({
  schemaVersion: z.literal('1.0'),
  transport: z.literal('stdio'),
  remoteTransportEnabled: z.literal(false),
  tools: z.array(
    z.object({
      name: z.string(),
      effect: z.enum(['read-only', 'workspace-write', 'session-state']),
      description: z.string(),
      maximumOutputBytes: z.number().int().positive(),
    }),
  ),
  resourceTemplate: z.literal('pcb://session/{sessionId}/{kind}/{id}'),
  prompts: z.array(z.object({ name: z.string(), effect: z.literal('read-only') })),
  maximumTextResourceBytes: z.number().int().positive(),
  binaryPolicy: z.literal('metadata-reference-only'),
});

const resourceKind = z.enum([
  'summary',
  'requirements',
  'decisions',
  'report',
  'rendering',
  'manifest',
  'release',
]);
const resource = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  kind: resourceKind,
  title: z.string().min(1).max(200),
  path: z.string().min(1),
  mimeType: z.string().min(1),
  media: z.enum(['text', 'binary']),
  sha256: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  bytes: z.number().int().nonnegative().max(MCP_MAX_BINARY_BYTES),
  sourceRevision: z.string().min(1),
  toolVersion: z.string().min(1),
});

export const projectSessionManifestSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    sessionId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    project: z.string().min(1),
    sourceRevision: z.string().min(1),
    resources: z.array(resource).min(1).max(100),
  })
  .superRefine((manifest, context) => {
    const identities = manifest.resources.map((item) => `${item.kind}/${item.id}`);
    const duplicate = identities.find((value, index) => identities.indexOf(value) !== index);
    if (duplicate)
      context.addIssue({
        code: 'custom',
        path: ['resources'],
        message: `Duplicate resource identity ${duplicate}.`,
      });
    for (const [index, item] of manifest.resources.entries()) {
      if (item.sourceRevision !== manifest.sourceRevision)
        context.addIssue({
          code: 'custom',
          path: ['resources', index, 'sourceRevision'],
          message: 'Resource revision must match the session revision.',
        });
      if (item.media === 'text' && item.bytes > MCP_MAX_TEXT_BYTES)
        context.addIssue({
          code: 'custom',
          path: ['resources', index, 'bytes'],
          message: `Text resources are limited to ${MCP_MAX_TEXT_BYTES} bytes.`,
        });
    }
  });

export const projectSessionSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sessionId: z.string(),
  project: z.string(),
  sourceRevision: z.string(),
  resources: z.array(
    resource.omit({ path: true }).extend({
      uri: z.string().startsWith('pcb://session/'),
    }),
  ),
  sessionHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});

export type ProjectSessionManifest = z.infer<typeof projectSessionManifestSchema>;
export type ProjectSession = z.infer<typeof projectSessionSchema>;
export type ProjectResourceKind = z.infer<typeof resourceKind>;
