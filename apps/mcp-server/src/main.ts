#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { PcbService, errorMessage } from '@pcb/core';
import { KicadCliAdapter, SafeProcessRunner } from '@pcb/kicad-adapter';
import { createServer } from './server.js';

const server = createServer(new PcbService(new KicadCliAdapter(new SafeProcessRunner())));
process.on('SIGINT', () => {
  void server.close().finally(() => process.exit(0));
});

server.connect(new StdioServerTransport()).catch((error: unknown) => {
  process.stderr.write(`PCB MCP failed: ${errorMessage(error)}\n`);
  process.exitCode = 1;
});
