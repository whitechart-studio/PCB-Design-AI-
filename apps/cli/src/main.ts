#!/usr/bin/env node
import { errorMessage } from '@pcb/core';
import { createProgram } from './commands/create-program.js';
import { createPcbService } from './composition/create-service.js';

const program = createProgram(createPcbService());

program.parseAsync().catch((error: unknown) => {
  process.stderr.write(`${JSON.stringify({ error: { message: errorMessage(error) } })}\n`);
  process.exitCode = 1;
});
