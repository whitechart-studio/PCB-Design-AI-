import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PcbService } from '@pcb/core';
import { registerPcbTools } from './tools/register-pcb-tools.js';

export function createServer(service: PcbService): McpServer {
  const server = new McpServer({ name: 'pcb-design-mcp', version: '0.1.0' });
  registerPcbTools(server, service);
  return server;
}
