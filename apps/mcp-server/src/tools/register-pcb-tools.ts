import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { inspectProjectInputSchema, runCheckInputSchema } from '@pcb/contracts';
import type {
  ComponentGovernanceService,
  ComponentSelectionService,
  BoardService,
  EngineeringErcService,
  KnowledgeService,
  LibraryValidationService,
  PcbService,
  RequirementsPolicyService,
  RoutingRuleService,
  ManufacturingDrcService,
  BoardAnalysisService,
  ManufacturingExportService,
  MechanicalReviewService,
  SchematicService,
  SystemArchitectureService,
} from '@pcb/core';

function result(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] };
}

export function registerPcbTools(
  server: McpServer,
  service: PcbService,
  knowledgeService: KnowledgeService,
  requirementsPolicyService: RequirementsPolicyService,
  systemArchitectureService: SystemArchitectureService,
  libraryValidationService: LibraryValidationService,
  componentGovernanceService: ComponentGovernanceService,
  schematicService: SchematicService,
  engineeringErcService: EngineeringErcService,
  componentSelectionService: ComponentSelectionService,
  boardService: BoardService,
  routingRuleService: RoutingRuleService,
  manufacturingDrcService: ManufacturingDrcService,
  boardAnalysisService: BoardAnalysisService,
  manufacturingExportService: ManufacturingExportService,
  mechanicalReviewService: MechanicalReviewService,
): void {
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
    async ({ boardPath, policyPath, outputDirectory, schematicPath }) =>
      result(
        await manufacturingExportService.export(
          boardPath,
          policyPath,
          outputDirectory,
          schematicPath,
        ),
      ),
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
    async ({ boardPath, profilePath, outputDirectory }) =>
      result(await mechanicalReviewService.review(boardPath, profilePath, outputDirectory)),
  );
}
