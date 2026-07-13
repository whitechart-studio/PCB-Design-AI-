import { spawn } from 'node:child_process';

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_OUTPUT_LIMIT_BYTES = 1024 * 1024;

export interface ProcessRunOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly maxStdoutBytes?: number;
  readonly maxStderrBytes?: number;
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly stdin?: string;
}

export interface ProcessResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly outcome: 'success' | 'failure' | 'signaled';
}

export interface ProcessRunner {
  run(
    command: string,
    args: readonly string[],
    options?: ProcessRunOptions,
  ): Promise<ProcessResult>;
}

export class SafeProcessRunner implements ProcessRunner {
  async run(
    command: string,
    args: readonly string[],
    options: ProcessRunOptions = {},
  ): Promise<ProcessResult> {
    const timeoutMs = positiveLimit(options.timeoutMs, DEFAULT_TIMEOUT_MS, 'timeoutMs');
    const maxStdoutBytes = positiveLimit(
      options.maxStdoutBytes,
      DEFAULT_OUTPUT_LIMIT_BYTES,
      'maxStdoutBytes',
    );
    const maxStderrBytes = positiveLimit(
      options.maxStderrBytes,
      DEFAULT_OUTPUT_LIMIT_BYTES,
      'maxStderrBytes',
    );

    return await new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        shell: false,
        cwd: options.cwd,
        env: options.env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let settled = false;

      const finish = (operation: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        options.signal?.removeEventListener('abort', abort);
        operation();
      };
      const terminate = (): void => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      };
      const abort = (): void => {
        terminate();
        finish(() => reject(new ProcessCancelledError()));
      };
      const timeout = setTimeout(() => {
        terminate();
        finish(() => reject(new ProcessTimeoutError(timeoutMs)));
      }, timeoutMs);
      timeout.unref();

      if (options.signal?.aborted) abort();
      else options.signal?.addEventListener('abort', abort, { once: true });

      child.stdin.end(options.stdin ?? '', 'utf8');

      child.stdout.on('data', (chunk: Buffer) => {
        stdoutBytes += chunk.byteLength;
        if (stdoutBytes > maxStdoutBytes) {
          terminate();
          finish(() => reject(new ProcessOutputLimitError('stdout', maxStdoutBytes)));
        } else stdout.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderrBytes += chunk.byteLength;
        if (stderrBytes > maxStderrBytes) {
          terminate();
          finish(() => reject(new ProcessOutputLimitError('stderr', maxStderrBytes)));
        } else stderr.push(chunk);
      });
      child.once('error', (error) =>
        finish(() => reject(new ProcessStartError(`Unable to start ${command}`, { cause: error }))),
      );
      child.once('close', (code, signal) =>
        finish(() =>
          resolve({
            stdout: Buffer.concat(stdout).toString('utf8'),
            stderr: Buffer.concat(stderr).toString('utf8'),
            exitCode: code,
            signal,
            outcome: signal ? 'signaled' : code === 0 ? 'success' : 'failure',
          }),
        ),
      );
    });
  }
}

export class ProcessStartError extends Error {
  readonly code = 'EXTERNAL_TOOL_FAILED';
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ProcessStartError';
  }
}

export class ProcessTimeoutError extends Error {
  readonly code = 'OPERATION_TIMEOUT';
  constructor(readonly timeoutMs: number) {
    super(`External tool exceeded the ${timeoutMs} ms timeout.`);
    this.name = 'ProcessTimeoutError';
  }
}

export class ProcessCancelledError extends Error {
  readonly code = 'OPERATION_CANCELLED';
  constructor() {
    super('External tool execution was cancelled.');
    this.name = 'ProcessCancelledError';
  }
}

export class ProcessOutputLimitError extends Error {
  readonly code = 'OUTPUT_LIMIT_EXCEEDED';
  constructor(
    readonly stream: 'stdout' | 'stderr',
    readonly limitBytes: number,
  ) {
    super(`External tool ${stream} exceeded the ${limitBytes} byte limit.`);
    this.name = 'ProcessOutputLimitError';
  }
}

function positiveLimit(value: number | undefined, fallback: number, name: string): number {
  const limit = value ?? fallback;
  if (!Number.isSafeInteger(limit) || limit <= 0)
    throw new TypeError(`${name} must be a positive safe integer.`);
  return limit;
}
