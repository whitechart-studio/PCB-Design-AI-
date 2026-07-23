import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  MCP_MAX_TEXT_BYTES,
  inspectProjectInputSchema,
  mcpToolSurface,
  runCheckInputSchema,
} from '@pcb/contracts';
import { PcbError } from '@pcb/core';
import type {
  BundleService,
  ComponentGovernanceService,
  ComponentSelectionService,
  BoardService,
  EngineeringErcService,
  GeneratedSchematicValidationService,
  GuardedEditService,
  KnowledgeService,
  LibraryValidationService,
  PcbService,
  RequirementsPolicyService,
  RoutingRuleService,
  SecurityHardeningService,
  ManufacturingDrcService,
  BoardAnalysisService,
  SchematicDeveloperService,
  SchematicIntentService,
  SchematicKnowledgeService,
  SchematicSymbolResolutionService,
  SchematicPatternService,
  SchematicQaService,
  SchematicResolverService,
  ManufacturingExportService,
  ManufacturingJobsetService,
  MechanicalReviewService,
  OperationsService,
  PlacementService,
  ProjectSessionService,
  QualityGateService,
  RevisionDiffService,
  EditTransactionService,
  KicadIpcQueryService,
  LifecycleReadinessService,
  SchematicService,
  SchematicWriteService,
  SystemArchitectureService,
} from '@pcb/core';

function result(value: unknown) {
  const output = JSON.stringify(value, null, 2);
  if (Buffer.byteLength(output) > MCP_MAX_TEXT_BYTES)
    throw new PcbError(
      'OUTPUT_LIMIT_EXCEEDED',
      `MCP tool result exceeds the ${MCP_MAX_TEXT_BYTES}-byte output limit.`,
      'Use a bounded query or expose the artifact through a project-session resource.',
    );
  return { content: [{ type: 'text' as const, text: output }] };
}

type ProgressExtra = {
  _meta?: { progressToken?: string | number | undefined };
  sendNotification: (notification: {
    method: 'notifications/progress';
    params: { progressToken: string | number; progress: number; total: number; message: string };
  }) => Promise<void>;
};

async function trackedResult(extra: ProgressExtra | undefined, operation: () => Promise<unknown>) {
  await notifyProgress(extra, 0, 'Operation started');
  const value = await operation();
  await notifyProgress(extra, 1, 'Operation completed');
  return result(value);
}

async function notifyProgress(extra: ProgressExtra | undefined, progress: number, message: string) {
  const token = extra?._meta?.progressToken;
  if (!extra || token === undefined) return;
  await extra.sendNotification({
    method: 'notifications/progress',
    params: { progressToken: token, progress, total: 1, message },
  });
}

export function registerPcbTools(
  targetServer: McpServer,
  service: PcbService,
  knowledgeService: KnowledgeService,
  bundleService: BundleService,
  requirementsPolicyService: RequirementsPolicyService,
  systemArchitectureService: SystemArchitectureService,
  libraryValidationService: LibraryValidationService,
  componentGovernanceService: ComponentGovernanceService,
  schematicDeveloperService: SchematicDeveloperService,
  schematicKnowledgeService: SchematicKnowledgeService,
  schematicSymbolResolutionService: SchematicSymbolResolutionService,
  schematicIntentService: SchematicIntentService,
  schematicResolverService: SchematicResolverService,
  schematicPatternService: SchematicPatternService,
  schematicQaService: SchematicQaService,
  schematicWriteService: SchematicWriteService,
  generatedSchematicValidationService: GeneratedSchematicValidationService,
  guardedEditService: GuardedEditService,
  schematicService: SchematicService,
  engineeringErcService: EngineeringErcService,
  componentSelectionService: ComponentSelectionService,
  boardService: BoardService,
  routingRuleService: RoutingRuleService,
  securityHardeningService: SecurityHardeningService,
  manufacturingDrcService: ManufacturingDrcService,
  boardAnalysisService: BoardAnalysisService,
  manufacturingExportService: ManufacturingExportService,
  manufacturingJobsetService: ManufacturingJobsetService,
  mechanicalReviewService: MechanicalReviewService,
  operationsService: OperationsService,
  placementService: PlacementService,
  projectSessionService: ProjectSessionService,
  qualityGateService: QualityGateService,
  revisionDiffService: RevisionDiffService,
  editTransactionService: EditTransactionService,
  kicadIpcQueryService: KicadIpcQueryService,
  lifecycleReadinessService: LifecycleReadinessService,
): void {
  const server = governedToolServer(targetServer);
  server.registerTool(
    'diff_design_revisions',
    {
      title: 'Diff design revisions semantically',
      description:
        'Compare two schematic or board revisions independent of text formatting and return classified changes plus tamper-evident audit metadata.',
      inputSchema: {
        beforePath: z.string().min(1),
        afterPath: z.string().min(1),
        kind: z.enum(['schematic', 'board']),
        actor: z.string().min(1).optional(),
        correlationId: z.string().min(1).optional(),
        idempotencyKey: z.string().min(1).optional(),
      },
    },
    async ({ beforePath, afterPath, kind, actor, correlationId, idempotencyKey }) =>
      result(
        await revisionDiffService.diff({
          beforePath,
          afterPath,
          kind,
          ...(actor ? { actor } : {}),
          ...(correlationId ? { correlationId } : {}),
          ...(idempotencyKey ? { idempotencyKey } : {}),
        }),
      ),
  );
  server.registerTool(
    'discover_kicad_ipc_instances',
    {
      title: 'Discover KiCad IPC instances',
      description:
        'Discover configured KiCad GUI/headless IPC instances with explicit selection metadata and token fingerprints only.',
      inputSchema: {
        instanceId: z.string().min(1).optional(),
        projectPath: z.string().min(1).optional(),
        token: z.string().min(1).optional(),
      },
    },
    async ({ instanceId, projectPath, token }) =>
      result(
        await guardedEditService.discover({
          ...(instanceId ? { instanceId } : {}),
          ...(projectPath ? { projectPath } : {}),
          ...(token ? { token } : {}),
        }),
      ),
  );
  server.registerTool(
    'preview_guarded_edit',
    {
      title: 'Preview guarded KiCad edit',
      description:
        'Preview a guarded edit transaction without mutating files, requiring explicit KiCad IPC instance selection when multiple instances exist.',
      inputSchema: { requestPath: z.string().min(1) },
    },
    async ({ requestPath }) => result(await guardedEditService.preview(requestPath)),
  );
  server.registerTool(
    'apply_guarded_edit',
    {
      title: 'Apply guarded KiCad edit',
      description:
        'Apply an explicitly approved guarded edit through KiCad IPC, validate it, audit it, and roll back from the snapshot on failure.',
      inputSchema: { requestPath: z.string().min(1) },
    },
    async ({ requestPath }, extra) =>
      trackedResult(extra, () => guardedEditService.apply(requestPath)),
  );
  server.registerTool(
    'discover_capabilities',
    {
      title: 'Discover PCB runtime capabilities',
      description:
        'Inspect the configured KiCad runtime, supported command surfaces, features, and library roots.',
    },
    async () => result(await service.discoverCapabilities()),
  );
  server.registerTool(
    'inspect_project',
    {
      title: 'Inspect KiCad project',
      description: 'Return a structured inventory of a local KiCad project.',
      inputSchema: inspectProjectInputSchema.shape,
    },
    async ({ path }) => result(await service.inspectProject(path)),
  );
  server.registerTool(
    'run_erc',
    {
      title: 'Run electrical rules check',
      description: 'Run KiCad ERC and return a structured validation report.',
      inputSchema: runCheckInputSchema.shape,
    },
    async ({ path, failOn }) => result(await service.runErc(path, failOn)),
  );
  server.registerTool(
    'run_drc',
    {
      title: 'Run design rules check',
      description: 'Run KiCad DRC and return a structured validation report.',
      inputSchema: runCheckInputSchema.shape,
    },
    async ({ path, failOn }) => result(await service.runDrc(path, failOn)),
  );
  server.registerTool(
    'list_engineering_knowledge',
    {
      title: 'List engineering knowledge',
      description:
        'Read the governed source and decision catalog. This tool cannot ingest or mutate records.',
    },
    async () => result(await knowledgeService.catalog()),
  );
  server.registerTool(
    'list_bundles',
    {
      title: 'List installed knowledge bundles',
      description:
        'Read installed schematic knowledge bundles, versions, hashes, domains, and trust states.',
    },
    async () => result(await bundleService.list()),
  );
  server.registerTool(
    'inspect_bundle',
    {
      title: 'Inspect installed knowledge bundle',
      description: 'Inspect one installed schematic knowledge bundle by ID.',
      inputSchema: { bundleId: z.string().min(1) },
    },
    async ({ bundleId }) => result(await bundleService.inspect(bundleId)),
  );
  server.registerTool(
    'inspect_bundle_pattern',
    {
      title: 'Inspect bundle schematic pattern',
      description:
        'Read one manufacturer schematic pattern with required symbols, nets, generated components, validation rules, drawing hints, and citation coverage.',
      inputSchema: { bundleId: z.string().min(1), patternId: z.string().min(1) },
    },
    async ({ bundleId, patternId }) =>
      result(await bundleService.inspectPattern(bundleId, patternId)),
  );
  server.registerTool(
    'list_bundle_sources',
    {
      title: 'List bundle source citations',
      description:
        'Return governed source records, content-addressing status, and component/pattern/rule citations for an installed bundle.',
      inputSchema: { bundleId: z.string().min(1) },
    },
    async ({ bundleId }) => result(await bundleService.sources(bundleId)),
  );
  server.registerTool(
    'diff_bundles',
    {
      title: 'Diff installed bundle versions',
      description:
        'Compare two installed bundle refs and report added, removed, changed, and breaking source/component/pattern/rule changes.',
      inputSchema: { oldRef: z.string().min(1), newRef: z.string().min(1) },
    },
    async ({ oldRef, newRef }) => result(await bundleService.diff(oldRef, newRef)),
  );
  server.registerTool(
    'update_bundle',
    {
      title: 'Preview or approve a bundle update',
      description:
        'Load a local bundle manifest, produce a diff against the installed version, and install only when approve is true.',
      inputSchema: { manifestPath: z.string().min(1), approve: z.boolean().default(false) },
    },
    async ({ manifestPath, approve }) => result(await bundleService.update(manifestPath, approve)),
  );
  server.registerTool(
    'analyze_bundle_impact',
    {
      title: 'Analyze bundle update impact',
      description:
        'Report which component IDs, pattern IDs, source IDs, and schematic intents are affected by an installed bundle.',
      inputSchema: { bundleId: z.string().min(1), projectPath: z.string().min(1).optional() },
    },
    async ({ bundleId, projectPath }) => result(await bundleService.impact(bundleId, projectPath)),
  );
  server.registerTool(
    'validate_design_specification',
    {
      title: 'Validate PCB design specification',
      description:
        'Validate a workspace-confined JSON or YAML specification with normalized units and explicit defaults.',
      inputSchema: { path: z.string().min(1) },
    },
    async ({ path }) => result(await requirementsPolicyService.validateSpecification(path)),
  );
  server.registerTool(
    'resolve_engineering_policy',
    {
      title: 'Resolve engineering policy profiles',
      description:
        'Resolve workspace policy profiles into effective settings, conflicts, and an audit trail.',
      inputSchema: { paths: z.array(z.string().min(1)).min(1).max(20) },
    },
    async ({ paths }) => result(await requirementsPolicyService.resolvePolicy(paths)),
  );
  server.registerTool(
    'generate_system_plan',
    {
      title: 'Generate hierarchical PCB system plan',
      description:
        'Generate a deterministic read-only architecture plan and report unresolved schematic-approval allocations.',
      inputSchema: {
        specificationPath: z.string().min(1),
        intentPath: z.string().min(1).optional(),
      },
    },
    async ({ specificationPath, intentPath }) =>
      result(await systemArchitectureService.generate(specificationPath, intentPath)),
  );
  server.registerTool(
    'validate_library_asset',
    {
      title: 'Validate KiCad library asset chain',
      description:
        'Validate a workspace-confined symbol, footprint, pin-pad mapping, and 3D model manifest.',
      inputSchema: { manifestPath: z.string().min(1) },
    },
    async ({ manifestPath }) => result(await libraryValidationService.validate(manifestPath)),
  );
  server.registerTool(
    'inspect_component_record',
    {
      title: 'Inspect approved component record',
      description:
        'Read a workspace-confined approved component record with manufacturer, ratings, sourcing, assets, and alternates.',
      inputSchema: { path: z.string().min(1) },
    },
    async ({ path }) => result(await componentGovernanceService.inspect(path)),
  );
  server.registerTool(
    'check_component_eligibility',
    {
      title: 'Check component production eligibility',
      description:
        'Check whether every referenced symbol, footprint, and 3D model is production-approved at the exact revision and fingerprint.',
      inputSchema: { path: z.string().min(1) },
    },
    async ({ path }) => result(await componentGovernanceService.eligibility(path)),
  );
  server.registerTool(
    'list_library_governance',
    {
      title: 'List library governance registry',
      description:
        'Read the local append-only promotion registry. This tool cannot promote or mutate library assets.',
    },
    async () => result(await componentGovernanceService.registry()),
  );
  server.registerTool(
    'rank_component_candidates',
    {
      title: 'Rank component candidates',
      description:
        'Read a workspace-confined selection request and rank candidates with explainable hard constraints, supply freshness, lifecycle, package capability, and cost.',
      inputSchema: { requestPath: z.string().min(1) },
    },
    async ({ requestPath }) => result(await componentSelectionService.rank(requestPath)),
  );
  server.registerTool(
    'get_schematic_developer_capabilities',
    {
      title: 'Get schematic developer capabilities',
      description: 'Return the no-GUI schematic command surface and recommended agent workflow.',
    },
    () => result(schematicDeveloperService.capabilities()),
  );
  server.registerTool(
    'plan_schematic_generation',
    {
      title: 'Plan schematic generation',
      description:
        'Produce a read-only agent execution plan from installed bundle pattern metadata through intent validation, KiCad preview, write, and generated schematic validation.',
      inputSchema: {
        bundleId: z.string().min(1).optional(),
        patternId: z.string().min(1).optional(),
        intentPath: z.string().min(1).optional(),
        outputDirectory: z.string().min(1).optional(),
        schematicPath: z.string().min(1).optional(),
        artifactsDirectory: z.string().min(1).optional(),
      },
    },
    async ({
      bundleId,
      patternId,
      intentPath,
      outputDirectory,
      schematicPath,
      artifactsDirectory,
    }) => {
      const bundlePattern =
        bundleId && patternId ? await bundleService.inspectPattern(bundleId, patternId) : undefined;
      return result(
        schematicDeveloperService.plan({
          ...(bundlePattern ? { bundlePattern } : {}),
          ...(bundleId ? { bundleRef: bundleId } : {}),
          ...(patternId ? { patternId } : {}),
          ...(intentPath ? { intentPath } : {}),
          ...(outputDirectory ? { outputDirectory } : {}),
          ...(schematicPath ? { schematicPath } : {}),
          ...(artifactsDirectory ? { artifactsDirectory } : {}),
        }),
      );
    },
  );
  server.registerTool(
    'inspect_component_knowledge',
    {
      title: 'Inspect schematic component knowledge',
      description: 'Read one ingested schematic symbol record by catalog ID or KiCad library ID.',
      inputSchema: { symbolId: z.string().min(1) },
    },
    async ({ symbolId }) => result(await schematicKnowledgeService.inspectSymbol(symbolId)),
  );
  server.registerTool(
    'inspect_component_intelligence',
    {
      title: 'Inspect schematic component intelligence',
      description:
        'Return governed pin roles, support-circuit requirements, layout cautions, maturity, and source IDs for one symbol.',
      inputSchema: { symbolId: z.string().min(1) },
    },
    async ({ symbolId }) => result(await schematicKnowledgeService.inspectIntelligence(symbolId)),
  );
  server.registerTool(
    'learn_reference_schematic_pattern',
    {
      title: 'Learn reference schematic pattern',
      description:
        'Read a workspace-confined KiCad reference schematic and persist reusable component, net, and hierarchy pattern evidence in the schematic knowledge base.',
      inputSchema: { schematicPath: z.string().min(1) },
    },
    async ({ schematicPath }, extra) =>
      trackedResult(extra, () => schematicKnowledgeService.learnReferencePattern(schematicPath)),
  );
  server.registerTool(
    'search_reference_schematic_patterns',
    {
      title: 'Search learned reference schematic patterns',
      description:
        'Search learned reference schematic patterns by component family, net name, inferred net domain, or source path.',
      inputSchema: { query: z.string().min(1) },
    },
    async ({ query }) => result(await schematicKnowledgeService.searchReferencePatterns(query)),
  );
  server.registerTool(
    'inspect_reference_schematic_pattern',
    {
      title: 'Inspect learned reference schematic pattern',
      description: 'Read one learned reference schematic pattern by ID from the schematic KB.',
      inputSchema: { patternId: z.string().min(1) },
    },
    async ({ patternId }) =>
      result(await schematicKnowledgeService.inspectReferencePattern(patternId)),
  );
  server.registerTool(
    'resolve_schematic_reference',
    {
      title: 'Resolve schematic reference',
      description:
        'Resolve an agent connection expression into endpoint and net references from the schematic knowledge base.',
      inputSchema: { expression: z.string().min(1) },
    },
    async ({ expression }) => result(await schematicResolverService.resolve(expression)),
  );
  server.registerTool(
    'resolve_schematic_symbols',
    {
      title: 'Resolve schematic symbols',
      description:
        'Resolve SchematicIntent component symbols against the KiCad knowledge catalog and report missing, ambiguous, or geometry-incomplete symbols.',
      inputSchema: { intentPath: z.string().min(1) },
    },
    async ({ intentPath }) =>
      result(await schematicSymbolResolutionService.resolveIntent(intentPath)),
  );
  server.registerTool(
    'analyze_schematic_qa',
    {
      title: 'Analyze schematic QA',
      description:
        'Analyze SchematicIntent pin-role connectivity, bundle pattern requirements, and known support-circuit risks without writing files.',
      inputSchema: {
        intentPath: z.string().min(1),
        bundleId: z.string().min(1).optional(),
        patternId: z.string().min(1).optional(),
      },
    },
    async ({ intentPath, bundleId, patternId }) =>
      result(
        await schematicQaService.analyze(intentPath, {
          ...(bundleId ? { bundleRef: bundleId } : {}),
          ...(patternId ? { patternId } : {}),
        }),
      ),
  );
  server.registerTool(
    'propose_schematic_qa_fixes',
    {
      title: 'Propose schematic QA fixes',
      description:
        'Create deterministic, approval-required pin connection and support-circuit repair proposals from schematic QA findings. This tool cannot apply changes.',
      inputSchema: {
        intentPath: z.string().min(1),
        bundleId: z.string().min(1).optional(),
        patternId: z.string().min(1).optional(),
      },
    },
    async ({ intentPath, bundleId, patternId }) =>
      result(
        await schematicQaService.propose(intentPath, {
          ...(bundleId ? { bundleRef: bundleId } : {}),
          ...(patternId ? { patternId } : {}),
        }),
      ),
  );
  server.registerTool(
    'preview_schematic_qa_repairs',
    {
      title: 'Preview schematic QA repairs',
      description:
        'Build a deterministic, approval-required repair plan for explicitly selected schematic QA proposals without writing files.',
      inputSchema: {
        intentPath: z.string().min(1),
        outputPath: z.string().min(1),
        proposalIds: z.array(z.string().min(1)).min(1),
        bundleId: z.string().min(1).optional(),
        patternId: z.string().min(1).optional(),
      },
    },
    async ({ intentPath, outputPath, proposalIds, bundleId, patternId }) =>
      result(
        await schematicQaService.previewRepairs(intentPath, {
          outputPath,
          proposalIds,
          ...(bundleId ? { bundleRef: bundleId } : {}),
          ...(patternId ? { patternId } : {}),
        }),
      ),
  );
  server.registerTool(
    'apply_schematic_qa_repairs',
    {
      title: 'Apply schematic QA repairs',
      description:
        'Write a new repaired SchematicIntent JSON artifact only after exact plan-hash approval; the source intent is never overwritten.',
      inputSchema: {
        intentPath: z.string().min(1),
        outputPath: z.string().min(1),
        proposalIds: z.array(z.string().min(1)).min(1),
        bundleId: z.string().min(1).optional(),
        patternId: z.string().min(1).optional(),
        planHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
        approvedBy: z.string().min(1),
      },
    },
    async (
      { intentPath, outputPath, proposalIds, bundleId, patternId, planHash, approvedBy },
      extra,
    ) =>
      trackedResult(extra, () =>
        schematicQaService.applyRepairs(
          intentPath,
          {
            outputPath,
            proposalIds,
            ...(bundleId ? { bundleRef: bundleId } : {}),
            ...(patternId ? { patternId } : {}),
          },
          { planHash, approvedBy },
        ),
      ),
  );
  server.registerTool(
    'draft_schematic_intent',
    {
      title: 'Draft schematic intent',
      description:
        'Draft SchematicIntent JSON from a supported support-circuit pattern without writing KiCad files.',
      inputSchema: {
        pattern: z.string().min(1),
        target: z.string().min(1),
        rail: z.string().min(1).optional(),
        value: z.string().min(1).optional(),
        vin: z.string().min(1).optional(),
        vinMax: z.string().min(1).optional(),
        vout: z.string().min(1).optional(),
        iout: z.string().min(1).optional(),
        frequency: z.string().min(1).optional(),
        rippleCurrent: z.string().min(1).optional(),
        rippleVoltage: z.string().min(1).optional(),
        feedbackReference: z.string().min(1).optional(),
      },
    },
    async (input) =>
      result(
        await schematicPatternService.draft({
          pattern: input.pattern,
          target: input.target,
          ...(input.rail ? { rail: input.rail } : {}),
          ...(input.value ? { value: input.value } : {}),
          ...(input.vin ? { vin: input.vin } : {}),
          ...(input.vinMax ? { vinMax: input.vinMax } : {}),
          ...(input.vout ? { vout: input.vout } : {}),
          ...(input.iout ? { iout: input.iout } : {}),
          ...(input.frequency ? { frequency: input.frequency } : {}),
          ...(input.rippleCurrent ? { rippleCurrent: input.rippleCurrent } : {}),
          ...(input.rippleVoltage ? { rippleVoltage: input.rippleVoltage } : {}),
          ...(input.feedbackReference ? { feedbackReference: input.feedbackReference } : {}),
        }),
      ),
  );
  server.registerTool(
    'validate_schematic_intent',
    {
      title: 'Validate schematic intent',
      description: 'Validate workspace-confined SchematicIntent before schematic file generation.',
      inputSchema: { path: z.string().min(1) },
    },
    async ({ path }) => result(await schematicIntentService.validate(path)),
  );
  server.registerTool(
    'preview_kicad_schematic',
    {
      title: 'Preview KiCad schematic generation',
      description:
        'Return the deterministic sheet/component/net write plan and structural findings without writing KiCad files.',
      inputSchema: { intentPath: z.string().min(1), production: z.boolean().optional() },
    },
    async ({ intentPath, production }) =>
      result(
        await schematicWriteService.previewKicad(intentPath, {
          ...(production === undefined ? {} : { production }),
        }),
      ),
  );
  server.registerTool(
    'write_kicad_schematic_preview',
    {
      title: 'Write KiCad schematic preview',
      description:
        'Write deterministic KiCad schematic files from valid intent to an approved output root.',
      inputSchema: {
        intentPath: z.string().min(1),
        outputDirectory: z.string().min(1),
        production: z.boolean().optional(),
      },
    },
    async ({ intentPath, outputDirectory, production }, extra) =>
      trackedResult(extra, () =>
        schematicWriteService.writeKicad(intentPath, outputDirectory, {
          ...(production === undefined ? {} : { production }),
        }),
      ),
  );
  server.registerTool(
    'validate_generated_schematic',
    {
      title: 'Validate generated schematic',
      description:
        'Gate a generated KiCad schematic against SchematicIntent, ERC, netlist comparison, PCB readiness, visual QA, and review artifacts.',
      inputSchema: {
        intentPath: z.string().min(1),
        schematicPath: z.string().min(1),
        artifactsDirectory: z.string().min(1),
      },
    },
    async ({ intentPath, schematicPath, artifactsDirectory }, extra) =>
      trackedResult(extra, () =>
        generatedSchematicValidationService.validate(intentPath, schematicPath, artifactsDirectory),
      ),
  );
  server.registerTool(
    'read_generated_schematic_artifacts',
    {
      title: 'Read generated schematic artifacts',
      description:
        'Read a generated schematic validation manifest and its review, BOM, and visual QA artifact references.',
      inputSchema: { manifestPath: z.string().min(1) },
    },
    async ({ manifestPath }) =>
      result(await generatedSchematicValidationService.readManifest(manifestPath)),
  );
  server.registerTool(
    'inspect_schematic_pcb_readiness',
    {
      title: 'Inspect schematic PCB readiness',
      description:
        'Read PCB handoff readiness from schematic intent and generated KiCad netlist without writing artifacts.',
      inputSchema: {
        intentPath: z.string().min(1),
        schematicPath: z.string().min(1),
      },
    },
    async ({ intentPath, schematicPath }) =>
      result(
        await generatedSchematicValidationService.inspectPcbReadiness(intentPath, schematicPath),
      ),
  );
  server.registerTool(
    'inspect_schematic',
    {
      title: 'Inspect hierarchical KiCad schematic',
      description: 'Read a workspace-confined schematic into a source-traceable structural model.',
      inputSchema: { path: z.string().min(1) },
    },
    async ({ path }) => result(await schematicService.inspect(path)),
  );
  server.registerTool(
    'get_schematic_netlist',
    {
      title: 'Get normalized schematic connectivity',
      description:
        'Return deterministic nets, endpoints, aliases, and unconnected pins without modifying the design.',
      inputSchema: { path: z.string().min(1) },
    },
    async ({ path }) => result(await schematicService.netlist(path)),
  );
  server.registerTool(
    'summarize_schematic',
    {
      title: 'Summarize schematic engineering content',
      description:
        'Return bounded component, hierarchy, interface, power-rail, and connectivity statistics.',
      inputSchema: { path: z.string().min(1) },
    },
    async ({ path }) => result(await schematicService.summary(path)),
  );
  server.registerTool(
    'report_schematic_hierarchy',
    {
      title: 'Report schematic hierarchy',
      description:
        'Return deterministic sheet tree, page order, cross-sheet labels, and unresolved hierarchy findings.',
      inputSchema: { path: z.string().min(1) },
    },
    async ({ path }) => result(await schematicService.hierarchy(path)),
  );
  server.registerTool(
    'run_engineering_erc',
    {
      title: 'Run engineering schematic checks',
      description:
        'Run read-only evidence-backed schematic rules with optional scoped, justified suppressions.',
      inputSchema: { path: z.string().min(1), policyPath: z.string().min(1).optional() },
    },
    async ({ path, policyPath }) => result(await engineeringErcService.run(path, policyPath)),
  );
  server.registerTool(
    'inspect_board_geometry',
    {
      title: 'Inspect KiCad board geometry',
      description:
        'Read a workspace-confined board into a source-traceable model of layers, footprints, pads, routing, vias, zones, graphics, groups, dimensions, rules, and stack-up.',
      inputSchema: { path: z.string().min(1) },
    },
    async ({ path }) => result(await boardService.inspect(path)),
  );
  server.registerTool(
    'analyze_board_mechanics',
    {
      title: 'Analyze board mechanical constraints',
      description:
        'Calculate closed contours, cutouts, area, dimensions, thickness, holes, keepouts, edge clearance, and enclosure compatibility.',
      inputSchema: { path: z.string().min(1), requirementsPath: z.string().min(1).optional() },
    },
    async ({ path, requirementsPath }) =>
      result(await boardService.mechanical(path, requirementsPath)),
  );
  server.registerTool(
    'analyze_board_stackup',
    {
      title: 'Analyze PCB stack-up and impedance intent',
      description:
        'Validate stack-up thickness, copper layers, materials, finish, impedance-to-net-class mappings, and fabricator compatibility.',
      inputSchema: {
        path: z.string().min(1),
        intentPath: z.string().min(1).optional(),
        profilePath: z.string().min(1).optional(),
      },
    },
    async ({ path, intentPath, profilePath }) =>
      result(await boardService.stackup(path, intentPath, profilePath)),
  );
  server.registerTool(
    'synthesize_board_rules',
    {
      title: 'Synthesize governed PCB routing rules',
      description:
        'Resolve precedence-aware routing constraints against normalized board nets and return deterministic KiCad rules, net classes, findings, and an audit trail without modifying files.',
      inputSchema: {
        boardPath: z.string().min(1),
        constraintsPath: z.string().min(1),
      },
    },
    async ({ boardPath, constraintsPath }) =>
      result(await routingRuleService.synthesize(boardPath, constraintsPath)),
  );
  server.registerTool(
    'run_manufacturing_drc',
    {
      title: 'Run manufacturing design-rule analysis',
      description:
        'Run read-only profile-driven fabrication, assembly, electrical, and mechanical checks with traceable waivers.',
      inputSchema: { boardPath: z.string().min(1), profilePath: z.string().min(1) },
    },
    async ({ boardPath, profilePath }) =>
      result(await manufacturingDrcService.run(boardPath, profilePath)),
  );
  server.registerTool(
    'analyze_board_signals',
    {
      title: 'Analyze PCB routing, power, thermal, EMC, and return paths',
      description:
        'Run read-only geometry-linked engineering screening with explicit assumptions, estimate quality, and remediation.',
      inputSchema: { boardPath: z.string().min(1), profilePath: z.string().min(1) },
    },
    async ({ boardPath, profilePath }) =>
      result(await boardAnalysisService.analyze(boardPath, profilePath)),
  );
  server.registerTool(
    'export_manufacturing_package',
    {
      title: 'Export a verified manufacturing package',
      description:
        'Write deterministic KiCad manufacturing outputs only inside approved artifact roots, validate every required file, and publish atomically with a source-traceable manifest.',
      inputSchema: {
        boardPath: z.string().min(1),
        policyPath: z.string().min(1),
        outputDirectory: z.string().min(1),
        schematicPath: z.string().min(1).optional(),
      },
    },
    async ({ boardPath, policyPath, outputDirectory, schematicPath }, extra) =>
      trackedResult(extra, () =>
        manufacturingExportService.export(boardPath, policyPath, outputDirectory, schematicPath),
      ),
  );
  server.registerTool(
    'plan_manufacturing_jobset',
    {
      title: 'Plan manufacturing jobset',
      description:
        'Validate a workspace-confined manufacturing jobset and return the deterministic job execution plan without writing files.',
      inputSchema: { jobsetPath: z.string().min(1) },
    },
    async ({ jobsetPath }) => result(await manufacturingJobsetService.plan(jobsetPath)),
  );
  server.registerTool(
    'run_manufacturing_jobset',
    {
      title: 'Run manufacturing jobset',
      description:
        'Execute a validated KiCad manufacturing jobset inside approved workspace roots while retaining structured partial failure results.',
      inputSchema: { jobsetPath: z.string().min(1) },
    },
    async ({ jobsetPath }, extra) =>
      trackedResult(extra, () => manufacturingJobsetService.run(jobsetPath)),
  );
  server.registerTool(
    'bundle_manufacturing_release',
    {
      title: 'Bundle manufacturing release',
      description:
        'Create a signed, hash-verified manufacturing release manifest only after all jobset exports and artifact checks pass.',
      inputSchema: {
        jobsetPath: z.string().min(1),
        outputDirectory: z.string().min(1).optional(),
      },
    },
    async ({ jobsetPath, outputDirectory }, extra) =>
      trackedResult(extra, () => manufacturingJobsetService.bundle(jobsetPath, outputDirectory)),
  );
  server.registerTool(
    'review_board_mechanics_3d',
    {
      title: 'Review board mechanics and create 3D artifacts',
      description:
        'Validate versioned enclosure, body, connector, mounting, keepout, and cable-access constraints, then atomically create controlled KiCad renders and a STEP model inside an approved artifact root.',
      inputSchema: {
        boardPath: z.string().min(1),
        profilePath: z.string().min(1),
        outputDirectory: z.string().min(1),
      },
    },
    async ({ boardPath, profilePath, outputDirectory }, extra) =>
      trackedResult(extra, () =>
        mechanicalReviewService.review(boardPath, profilePath, outputDirectory),
      ),
  );
  server.registerTool(
    'analyze_component_placement',
    {
      title: 'Analyze component placement quality',
      description:
        'Read-only component-linked analysis of grouping, flow, decoupling, connector access, orientation, envelope clearance, rework, thermal, height, and noise isolation.',
      inputSchema: { boardPath: z.string().min(1), profilePath: z.string().min(1) },
    },
    async ({ boardPath, profilePath }) =>
      result(await placementService.analyze(boardPath, profilePath)),
  );
  server.registerTool(
    'propose_component_placement',
    {
      title: 'Create a guarded component placement proposal',
      description:
        'Create a deterministic read-only semantic placement proposal with fixed-constraint enforcement, collision checks, rationale, confidence, and explicit approval requirement. This tool cannot apply changes.',
      inputSchema: { boardPath: z.string().min(1), profilePath: z.string().min(1) },
    },
    async ({ boardPath, profilePath }) =>
      result(await placementService.propose(boardPath, profilePath)),
  );
  server.registerTool(
    'get_mcp_surface',
    {
      title: 'Get governed MCP surface',
      description: 'Return the versioned tool effects, output limits, and resource policy.',
    },
    () => result(projectSessionService.surface()),
  );
  server.registerTool(
    'validate_quality_fixture_matrix',
    {
      title: 'Validate KiCad compatibility fixture matrix',
      description:
        'Validate reviewed KiCad compatibility fixtures, license metadata, regeneration review gates, and drift-check scope without writing files.',
      inputSchema: { manifestPath: z.string().min(1) },
    },
    async ({ manifestPath }) => result(await qualityGateService.fixtureMatrix(manifestPath)),
  );
  server.registerTool(
    'validate_reference_design_workflow',
    {
      title: 'Validate end-to-end reference design workflow',
      description:
        'Validate the requirements-to-manufacturing reference workflow evidence, final package pointer, traceability report, and no-manual-surgery policy.',
      inputSchema: { manifestPath: z.string().min(1) },
    },
    async ({ manifestPath }) => result(await qualityGateService.referenceDesign(manifestPath)),
  );
  server.registerTool(
    'check_performance_budgets',
    {
      title: 'Check quality performance budgets',
      description:
        'Check large-project parser, export, MCP payload, startup, memory, and cancellation budgets against recorded fixture results.',
      inputSchema: { manifestPath: z.string().min(1) },
    },
    async ({ manifestPath }) => result(await qualityGateService.performanceBudgets(manifestPath)),
  );
  server.registerTool(
    'validate_lifecycle_readiness',
    {
      title: 'Validate lifecycle readiness',
      description:
        'Validate end-to-end CLI stage coverage, safe MCP operations, evidence paths, reference design completion, documentation, and release matrix readiness.',
      inputSchema: { manifestPath: z.string().min(1) },
    },
    async ({ manifestPath }) => result(await lifecycleReadinessService.validate(manifestPath)),
  );
  server.registerTool(
    'collect_operations_diagnostics',
    {
      title: 'Collect redacted operations diagnostics',
      description:
        'Return protocol-clean diagnostics with correlation ID, operation timing, package versions, and redacted environment values without dumping raw paths or secrets.',
      inputSchema: {
        correlationId: z.string().min(1).optional(),
        environmentKeys: z.array(z.string().min(1)).max(50).optional(),
      },
    },
    async ({ correlationId, environmentKeys }) =>
      result(
        await operationsService.diagnostics({
          ...(correlationId ? { correlationId } : {}),
          ...(environmentKeys ? { environmentKeys } : {}),
        }),
      ),
  );
  server.registerTool(
    'validate_distribution_release_plan',
    {
      title: 'Validate distribution release plan',
      description:
        'Validate signed package, container, checksum, SBOM, provenance, smoke-test, rollback, and least-privilege release evidence without publishing artifacts.',
      inputSchema: { manifestPath: z.string().min(1) },
    },
    async ({ manifestPath }) => result(await operationsService.releasePlan(manifestPath)),
  );
  server.registerTool(
    'validate_security_hardening',
    {
      title: 'Validate security hardening manifest',
      description:
        'Validate untrusted-file, container, MCP, IPC-token, browser-GUI, and supply-chain hardening evidence without mutating workspace state.',
      inputSchema: { manifestPath: z.string().min(1) },
    },
    async ({ manifestPath }) => result(await securityHardeningService.validate(manifestPath)),
  );
  server.registerTool(
    'open_project_session',
    {
      title: 'Open a read-only project resource session',
      description:
        'Validate a workspace-confined session manifest and activate its immutable resource URIs in server memory. This does not modify workspace files.',
      inputSchema: { manifestPath: z.string().min(1) },
    },
    async ({ manifestPath }) => result(await projectSessionService.open(manifestPath)),
  );
  server.registerTool(
    'preview_edit_transaction',
    {
      title: 'Preview guarded edit transaction',
      description:
        'Hash the current and proposed files and return the exact immutable planHash required for approval. No files are modified.',
      inputSchema: { specificationPath: z.string().min(1) },
    },
    async ({ specificationPath }) =>
      result(await editTransactionService.preview(specificationPath)),
  );
  server.registerTool(
    'apply_edit_transaction',
    {
      title: 'Apply approved guarded edit transaction',
      description:
        'Apply only the exact approved plan, validate it, retain a recovery journal, and automatically roll back failed validation.',
      inputSchema: {
        specificationPath: z.string().min(1),
        planHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
        approvedBy: z.string().min(1),
      },
    },
    async ({ specificationPath, planHash, approvedBy }, extra) =>
      trackedResult(extra, () =>
        editTransactionService.apply(specificationPath, { planHash, approvedBy }),
      ),
  );
  server.registerTool(
    'recover_edit_transaction',
    {
      title: 'Recover interrupted edit transaction',
      description:
        'Restore the pre-edit snapshot when an interrupted transaction journal is found.',
      inputSchema: { transactionId: z.string().min(1) },
    },
    async ({ transactionId }, extra) =>
      trackedResult(extra, () => editTransactionService.recover(transactionId)),
  );
  server.registerTool(
    'discover_kicad_ipc',
    {
      title: 'Discover authenticated KiCad IPC instances',
      description:
        'Return redacted instance identifiers and capability metadata. Socket paths and authentication tokens are never returned.',
      inputSchema: { instanceId: z.string().min(1).optional() },
    },
    async ({ instanceId }) => result(await kicadIpcQueryService.discover(instanceId)),
  );
  server.registerTool(
    'query_kicad_ipc',
    {
      title: 'Query KiCad through authenticated IPC',
      description:
        'Run a bounded, typed, read-only KiCad IPC operation with explicit multi-instance selection and busy retries.',
      inputSchema: {
        operation: z.enum(['get-version', 'get-open-documents']),
        instanceId: z.string().min(1).optional(),
        timeoutMs: z.number().int().min(100).max(60_000).default(5_000),
        retries: z.number().int().min(0).max(5).default(2),
      },
    },
    async ({ operation, instanceId, timeoutMs, retries }) =>
      result(
        await kicadIpcQueryService.execute(operation, {
          ...(instanceId ? { instanceId } : {}),
          timeoutMs,
          retries,
        }),
      ),
  );
}

function governedToolServer(target: McpServer): McpServer {
  const registerTool: McpServer['registerTool'] = (name, config, handler) => {
    const descriptor = mcpToolSurface.find((item) => item.name === name);
    if (!descriptor)
      throw new PcbError('INTERNAL_ERROR', `MCP tool ${name} is missing from the surface.`);
    return target.registerTool(
      name,
      {
        ...config,
        description: `${descriptor.description} ${config.description ?? ''}`.trim(),
        annotations: {
          ...config.annotations,
          readOnlyHint: descriptor.effect === 'read-only',
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      handler,
    );
  };
  return { registerTool } as unknown as McpServer;
}
