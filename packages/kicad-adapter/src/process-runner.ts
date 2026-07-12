import { spawn } from 'node:child_process';
import { PcbError } from '@pcb/core';

export interface ProcessResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}
export interface ProcessRunner {
  run(command: string, args: readonly string[], signal?: AbortSignal): Promise<ProcessResult>;
}

export class SafeProcessRunner implements ProcessRunner {
  async run(
    command: string,
    args: readonly string[],
    signal?: AbortSignal,
  ): Promise<ProcessResult> {
    return await new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        shell: false,
        signal,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
        stderr += chunk;
      });
      child.once('error', (error) =>
        reject(
          new PcbError('PROCESS_START_FAILED', `Unable to start ${command}`, { cause: error }),
        ),
      );
      child.once('close', (code) => resolve({ stdout, stderr, exitCode: code ?? -1 }));
    });
  }
}
