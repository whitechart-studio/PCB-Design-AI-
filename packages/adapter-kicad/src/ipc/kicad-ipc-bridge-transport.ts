import { PcbError } from '@pcb/core';
import type { ProcessRunner } from '@pcb/infrastructure';

export type KicadBridgeRequest =
  | { operation: 'get-version' | 'get-open-documents' }
  | {
      operation: 'transaction';
      targetPath: string;
      idempotencyKey: string;
      edits: Array<{ op: string; target: string; value: string }>;
    };

export interface KicadBridgeResponse {
  status: 'ok' | 'busy' | 'error';
  apiVersion: string;
  kicadVersion: string;
  data?: unknown;
  error?: { code: string; message: string; remediation?: string };
}

export class ProcessKicadIpcBridgeTransport {
  public constructor(
    private readonly runner: ProcessRunner,
    private readonly helperExecutable: string,
  ) {}

  public async exchange(input: {
    endpoint: string;
    token: string;
    request: KicadBridgeRequest;
    timeoutMs: number;
  }): Promise<KicadBridgeResponse> {
    const result = await this.runner.run(this.helperExecutable, [], {
      timeoutMs: input.timeoutMs,
      maxStdoutBytes: 1024 * 1024,
      maxStderrBytes: 16 * 1024,
      stdin: JSON.stringify(input.request),
      env: {
        ...process.env,
        KICAD_API_SOCKET: input.endpoint,
        KICAD_API_TOKEN: input.token,
      },
    });
    if (result.exitCode !== 0)
      throw new PcbError(
        'EXTERNAL_TOOL_FAILED',
        'KiCad IPC bridge failed without exposing its environment or authentication token.',
      );
    let response: unknown;
    try {
      response = JSON.parse(result.stdout);
    } catch {
      throw new PcbError('EXTERNAL_TOOL_FAILED', 'KiCad IPC bridge returned invalid JSON.');
    }
    if (!isResponse(response))
      throw new PcbError('EXTERNAL_TOOL_FAILED', 'KiCad IPC bridge returned an invalid envelope.');
    if (response.status === 'error')
      throw new PcbError(
        bridgeErrorCode(response.error?.code),
        response.error?.message ?? 'KiCad IPC bridge rejected the operation.',
        response.error?.remediation,
      );
    return response;
  }
}

function isResponse(value: unknown): value is KicadBridgeResponse {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    (item['status'] === 'ok' || item['status'] === 'busy' || item['status'] === 'error') &&
    typeof item['apiVersion'] === 'string' &&
    typeof item['kicadVersion'] === 'string'
  );
}

function bridgeErrorCode(
  code: string | undefined,
):
  | 'INVALID_REQUEST'
  | 'CAPABILITY_UNAVAILABLE'
  | 'ENGINEERING_VALIDATION_FAILED'
  | 'EXTERNAL_TOOL_FAILED' {
  if (code === 'INVALID_REQUEST') return code;
  if (code === 'CAPABILITY_UNAVAILABLE') return code;
  if (code === 'ENGINEERING_VALIDATION_FAILED') return code;
  return 'EXTERNAL_TOOL_FAILED';
}
