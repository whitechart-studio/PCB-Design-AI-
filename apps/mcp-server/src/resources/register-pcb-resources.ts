import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ProjectSessionService } from '@pcb/core';

export function registerPcbResources(
  server: McpServer,
  projectSessionService: ProjectSessionService,
): void {
  const template = new ResourceTemplate('pcb://session/{sessionId}/{kind}/{id}', {
    list: () => Promise.resolve({ resources: projectSessionService.listResources() }),
  });
  server.registerResource(
    'project-session-resource',
    template,
    {
      title: 'PCB project session resource',
      description:
        'Read-only, hash-verified workspace resource. Binary artifacts return metadata references and are never embedded.',
    },
    async (uri, variables) => {
      const resource = await projectSessionService.read(
        variable(variables['sessionId']),
        variable(variables['kind']),
        variable(variables['id']),
      );
      return {
        contents: [
          {
            uri: uri.toString(),
            mimeType: resource.mimeType,
            text: resource.text,
          },
        ],
      };
    },
  );
}

function variable(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}
