import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { inspectProjectInputSchema, runCheckInputSchema } from '@pcb/contracts';
import type {
  KnowledgeService,
  LibraryValidationService,
  PcbService,
  RequirementsPolicyService,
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
    async ({ path }) => result(await service.runErc(path)),
  );
  server.registerTool(
    'run_drc',
    {
      title: 'Run design rules check',
      description: 'Run KiCad DRC and return a structured validation report.',
      inputSchema: runCheckInputSchema.shape,
    },
    async ({ path }) => result(await service.runDrc(path)),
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
}
