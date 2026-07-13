import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export function registerPcbPrompts(server: McpServer): void {
  server.registerPrompt(
    'pcb_engineering_workflow',
    {
      title: 'Plan a governed PCB engineering workflow',
      description:
        'Read-only prompt that guides an agent through evidence, validation, review artifacts, and approval boundaries.',
      argsSchema: {
        objective: z.string().min(1).max(2_000),
        stage: z.enum([
          'requirements',
          'schematic',
          'layout',
          'verification',
          'mechanical',
          'manufacturing',
        ]),
      },
    },
    ({ objective, stage }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Objective: ${objective}`,
              `Lifecycle stage: ${stage}`,
              'Use only the governed MCP surface and workspace-scoped project resources.',
              'Identify source evidence, assumptions, validation gates, artifact hashes, and tool versions.',
              'State every side effect before invoking a workspace-write tool.',
              'Do not apply placement or design edits without an explicit approved transaction capability.',
            ].join('\n'),
          },
        },
      ],
    }),
  );
}
