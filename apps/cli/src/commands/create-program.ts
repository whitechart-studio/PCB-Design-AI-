import { Command } from 'commander';
import { PcbError, type PcbService, type WorkspaceService } from '@pcb/core';
import { printJson } from '../presenters/json-presenter.js';

export function createProgram(service: PcbService, workspaceService: WorkspaceService): Command {
  const program = new Command()
    .name('pcb')
    .description('Professional KiCad automation CLI')
    .version('0.1.0');
  program
    .command('doctor')
    .description('Verify the local PCB automation environment')
    .action(async () => {
      const report = await service.discoverCapabilities();
      printJson(report);
      if (report.status === 'unavailable' || report.status === 'incompatible') process.exitCode = 4;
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
  const workspace = program.command('workspace').description('Inspect workspace path policy');
  workspace
    .command('check')
    .argument('<path>')
    .requiredOption('--access <access>', 'read or write')
    .action(async (path: string, options: { access: string }) => {
      if (options.access !== 'read' && options.access !== 'write')
        throw new PcbError('INVALID_REQUEST', '--access must be read or write.');
      const report = await workspaceService.check(path, options.access);
      printJson(report);
      if (!report.allowed) process.exitCode = 3;
    });
  return program;
}
