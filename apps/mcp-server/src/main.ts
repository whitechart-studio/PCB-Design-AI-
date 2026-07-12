#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { errorMessage } from '@pcb/core';
import { createPcbService } from './composition/create-service.js';
import { createServer } from './server.js';

const server = createServer(createPcbService());
process.on('SIGINT', () => {
  void server.close().finally(() => process.exit(0));
});

server.connect(new StdioServerTransport()).catch((error: unknown) => {
  process.stderr.write(`PCB MCP failed: ${errorMessage(error)}\n`);
  process.exitCode = 1;
});
