import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { inspectProjectInputSchema, runCheckInputSchema } from '@pcb/contracts';
import type { PcbService } from '@pcb/core';

function result(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] };
}

export function createServer(service: PcbService): McpServer {
  const server = new McpServer({ name: 'pcb-design-mcp', version: '0.1.0' });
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
  return server;
}
