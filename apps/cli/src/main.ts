#!/usr/bin/env node
import { Command } from 'commander';
import { PcbService, errorMessage } from '@pcb/core';
import { KicadCliAdapter, SafeProcessRunner } from '@pcb/kicad-adapter';

const service = new PcbService(new KicadCliAdapter(new SafeProcessRunner()));
const program = new Command()
  .name('pcb')
  .description('Professional KiCad automation CLI')
  .version('0.1.0');

program
  .command('doctor')
  .description('Verify the local PCB automation environment')
  .action(async () => {
    const runner = new SafeProcessRunner();
    const result = await runner.run(process.env['KICAD_CLI'] ?? 'kicad-cli', ['version']);
    if (result.exitCode !== 0) throw new Error(result.stderr || 'kicad-cli check failed');
    print({ status: 'ok', node: process.version, kicad: result.stdout.trim() });
  });

program
  .command('inspect')
  .description('Inspect a KiCad project')
  .argument('<path>')
  .action(async (path: string) => print(await service.inspectProject(path)));

const check = program.command('check').description('Run electrical or design-rule validation');
check
  .command('erc')
  .argument('<schematic>')
  .action(async (path: string) => print(await service.runErc(path)));
check
  .command('drc')
  .argument('<board>')
  .action(async (path: string) => print(await service.runDrc(path)));

function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

program.parseAsync().catch((error: unknown) => {
  process.stderr.write(`${JSON.stringify({ error: { message: errorMessage(error) } })}\n`);
  process.exitCode = 1;
});
