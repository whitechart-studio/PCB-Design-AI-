import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { inspectProjectInputSchema, runCheckInputSchema } from '@pcb/contracts';
import type { KnowledgeService, PcbService } from '@pcb/core';

function result(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] };
}

export function registerPcbTools(
  server: McpServer,
  service: PcbService,
  knowledgeService: KnowledgeService,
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
}
