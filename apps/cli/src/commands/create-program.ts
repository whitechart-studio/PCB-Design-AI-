import { Command } from 'commander';
import type { PcbService } from '@pcb/core';
import { SafeProcessRunner } from '@pcb/infrastructure';
import { printJson } from '../presenters/json-presenter.js';

export function createProgram(service: PcbService): Command {
  const program = new Command()
    .name('pcb')
    .description('Professional KiCad automation CLI')
    .version('0.1.0');
  program
    .command('doctor')
    .description('Verify the local PCB automation environment')
    .action(async () => {
      const result = await new SafeProcessRunner().run(process.env['KICAD_CLI'] ?? 'kicad-cli', [
        'version',
      ]);
      if (result.exitCode !== 0) throw new Error(result.stderr || 'kicad-cli check failed');
      printJson({ status: 'ok', node: process.version, kicad: result.stdout.trim() });
    });
  program
    .command('inspect')
    .description('Inspect a KiCad project')
    .argument('<path>')
    .action(async (path: string) => printJson(await service.inspectProject(path)));
  const check = program.command('check').description('Run electrical or design-rule validation');
  check
    .command('erc')
    .argument('<schematic>')
    .action(async (path: string) => printJson(await service.runErc(path)));
  check
    .command('drc')
    .argument('<board>')
    .action(async (path: string) => printJson(await service.runDrc(path)));
  return program;
}
