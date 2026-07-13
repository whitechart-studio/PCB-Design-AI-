import { describe, expect, it, vi } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerPcbResources } from './register-pcb-resources.js';

describe('registerPcbResources', () => {
  it('registers a read-only template and returns text or safe-reference content', async () => {
    let callback: ((uri: URL, variables: Record<string, string>) => Promise<unknown>) | undefined;
    const registerResource = vi.fn(
      (
        _name: string,
        _template: unknown,
        config: { description?: string },
        handler: typeof callback,
      ) => {
        expect(config.description).toContain('Read-only');
        callback = handler;
      },
    );
    const read = vi.fn().mockResolvedValue({
      uri: 'pcb://session/test/summary/overview',
      mimeType: 'application/json',
      text: '{"ok":true}',
    });
    registerPcbResources(
      { registerResource } as unknown as McpServer,
      { listResources: () => [], read } as never,
    );
    expect(registerResource).toHaveBeenCalledOnce();
    await expect(
      callback?.(new URL('pcb://session/test/summary/overview'), {
        sessionId: 'test',
        kind: 'summary',
        id: 'overview',
      }),
    ).resolves.toMatchObject({
      contents: [{ mimeType: 'application/json', text: '{"ok":true}' }],
    });
    expect(read).toHaveBeenCalledWith('test', 'summary', 'overview');
  });
});
