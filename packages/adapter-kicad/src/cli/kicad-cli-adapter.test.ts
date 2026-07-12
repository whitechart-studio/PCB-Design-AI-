import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KicadCliAdapter } from './kicad-cli-adapter.js';
import type { ProcessRunner } from '@pcb/infrastructure';

class FakeRunner implements ProcessRunner {
  readonly calls: string[][] = [];
  result = { stdout: '9.0.2\n', stderr: '', exitCode: 0 };
  run(_command: string, args: readonly string[]) {
    this.calls.push([...args]);
    return Promise.resolve(this.result);
  }
}

describe('KicadCliAdapter', () => {
  it('inspects project files and reports the KiCad version', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pcb-test-'));
    const project = join(directory, 'controller.kicad_pro');
    await writeFile(project, '{}');
    await writeFile(join(directory, 'controller.kicad_pcb'), '(kicad_pcb)');
    const runner = new FakeRunner();
    const summary = await new KicadCliAdapter(runner).inspectProject(project);
    expect(summary.projectName).toBe('controller');
    expect(summary.files).toHaveLength(2);
    expect(runner.calls[0]).toEqual(['version']);
  });

  it('runs ERC and DRC with safe argument arrays', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pcb-test-'));
    const schematic = join(directory, 'controller.kicad_sch');
    const board = join(directory, 'controller.kicad_pcb');
    await writeFile(schematic, '(kicad_sch)');
    await writeFile(board, '(kicad_pcb)');
    const runner = new FakeRunner();
    const adapter = new KicadCliAdapter(runner);
    expect((await adapter.runErc(schematic)).passed).toBe(true);
    runner.result = { stdout: '', stderr: 'clearance violation', exitCode: 5 };
    const drc = await adapter.runDrc(board);
    expect(drc.passed).toBe(false);
    expect(drc.findings[0]?.severity).toBe('error');
    expect(runner.calls[0]?.slice(0, 2)).toEqual(['sch', 'erc']);
    expect(runner.calls[1]?.slice(0, 2)).toEqual(['pcb', 'drc']);
  });
});
