import { describe, expect, it } from 'vitest';
import { SafeProcessRunner } from './process-runner.js';

describe('SafeProcessRunner', () => {
  it('captures stdout, stderr, and the exit code', async () => {
    const result = await new SafeProcessRunner().run(process.execPath, [
      '-e',
      "process.stdout.write('ok'); process.stderr.write('note')",
    ]);
    expect(result).toEqual({ stdout: 'ok', stderr: 'note', exitCode: 0 });
  });

  it('wraps executable start failures in a domain error', async () => {
    await expect(
      new SafeProcessRunner().run('/definitely/missing/pcb-command', []),
    ).rejects.toMatchObject({ code: 'PROCESS_START_FAILED' });
  });
});
