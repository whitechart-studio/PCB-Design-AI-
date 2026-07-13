import { describe, expect, it } from 'vitest';
import {
  ProcessCancelledError,
  ProcessOutputLimitError,
  ProcessTimeoutError,
  SafeProcessRunner,
} from './process-runner.js';

describe('SafeProcessRunner', () => {
  it('captures bounded output and classifies a successful exit', async () => {
    const result = await new SafeProcessRunner().run(process.execPath, [
      '-e',
      "process.stdout.write('ok'); process.stderr.write('note')",
    ]);
    expect(result).toEqual({
      stdout: 'ok',
      stderr: 'note',
      exitCode: 0,
      signal: null,
      outcome: 'success',
    });
  });

  it('classifies a non-zero exit without throwing', async () => {
    const result = await new SafeProcessRunner().run(process.execPath, [
      '-e',
      'process.exitCode = 7',
    ]);
    expect(result).toMatchObject({ exitCode: 7, outcome: 'failure' });
  });

  it('writes bounded request data to child stdin', async () => {
    const result = await new SafeProcessRunner().run(
      process.execPath,
      ['-e', "process.stdin.on('data', value => process.stdout.write(value))"],
      { stdin: '{"operation":"probe"}' },
    );
    expect(result.stdout).toBe('{"operation":"probe"}');
  });

  it('wraps executable start failures in a stable error', async () => {
    await expect(
      new SafeProcessRunner().run('/definitely/missing/pcb-command', []),
    ).rejects.toMatchObject({ code: 'EXTERNAL_TOOL_FAILED' });
  });

  it('terminates and classifies timed-out processes', async () => {
    await expect(
      new SafeProcessRunner().run(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        timeoutMs: 25,
      }),
    ).rejects.toBeInstanceOf(ProcessTimeoutError);
  });

  it('terminates and classifies aborted processes', async () => {
    const controller = new AbortController();
    const operation = new SafeProcessRunner().run(
      process.execPath,
      ['-e', 'setInterval(() => {}, 1000)'],
      { signal: controller.signal },
    );
    controller.abort();
    await expect(operation).rejects.toBeInstanceOf(ProcessCancelledError);
  });

  it.each(['stdout', 'stderr'] as const)(
    'bounds %s before it can exhaust memory',
    async (stream) => {
      const expression = `process.${stream}.write('x'.repeat(2048))`;
      await expect(
        new SafeProcessRunner().run(process.execPath, ['-e', expression], {
          maxStdoutBytes: stream === 'stdout' ? 64 : 4096,
          maxStderrBytes: stream === 'stderr' ? 64 : 4096,
        }),
      ).rejects.toBeInstanceOf(ProcessOutputLimitError);
    },
  );

  it('rejects invalid resource limits before spawning', async () => {
    await expect(
      new SafeProcessRunner().run(process.execPath, ['--version'], { timeoutMs: 0 }),
    ).rejects.toBeInstanceOf(TypeError);
  });
});
