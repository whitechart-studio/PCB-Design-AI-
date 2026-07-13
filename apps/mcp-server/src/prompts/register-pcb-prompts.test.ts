import { describe, expect, it, vi } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerPcbPrompts } from './register-pcb-prompts.js';

describe('registerPcbPrompts', () => {
  it('registers a bounded read-only engineering workflow prompt', () => {
    let registered:
      | {
          name: string;
          description: string | undefined;
          callback: (input: { objective: string; stage: string }) => {
            messages: Array<{ content: { text: string } }>;
          };
        }
      | undefined;
    const registerPrompt = vi.fn(
      (
        name: string,
        config: { description?: string },
        callback: (input: { objective: string; stage: string }) => {
          messages: Array<{ content: { text: string } }>;
        },
      ) => {
        registered = { name, description: config.description, callback };
      },
    );
    registerPcbPrompts({ registerPrompt } as unknown as McpServer);
    expect(registerPrompt).toHaveBeenCalledOnce();
    expect(registered?.name).toBe('pcb_engineering_workflow');
    expect(registered?.description).toContain('Read-only');
    expect(
      registered?.callback({ objective: 'Review controller', stage: 'layout' }).messages[0]?.content
        .text,
    ).toContain('State every side effect');
  });
});
