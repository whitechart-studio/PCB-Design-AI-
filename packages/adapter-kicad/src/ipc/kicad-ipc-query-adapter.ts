import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { KicadIpcQueryOperation, KicadIpcQueryResult } from '@pcb/contracts';
import { PcbError, type KicadIpcQueryPort } from '@pcb/core';
import type { ProcessRunner } from '@pcb/infrastructure';

export interface KicadIpcTransportResponse {
  status: 'ok' | 'busy';
  apiVersion: string;
  kicadVersion: string;
  data?: unknown;
}

export interface KicadIpcTransport {
  exchange(request: {
    endpoint: string;
    token: string;
    operation: KicadIpcQueryOperation;
    timeoutMs: number;
  }): Promise<KicadIpcTransportResponse>;
}

export class ProcessKicadIpcTransport implements KicadIpcTransport {
  public constructor(
    private readonly runner: ProcessRunner,
    private readonly helperExecutable: string,
  ) {}

  public async exchange(request: {
    endpoint: string;
    token: string;
    operation: KicadIpcQueryOperation;
    timeoutMs: number;
  }): Promise<KicadIpcTransportResponse> {
    const result = await this.runner.run(this.helperExecutable, [], {
      timeoutMs: request.timeoutMs,
      maxStdoutBytes: 256 * 1024,
      maxStderrBytes: 8 * 1024,
      stdin: JSON.stringify({ operation: request.operation }),
      env: {
        ...process.env,
        KICAD_API_SOCKET: request.endpoint,
        KICAD_API_TOKEN: request.token,
      },
    });
    if (result.exitCode !== 0)
      throw new PcbError(
        'EXTERNAL_TOOL_FAILED',
        'KiCad IPC helper failed without exposing its environment or token.',
      );
    let response: unknown;
    try {
      response = JSON.parse(result.stdout);
    } catch {
      throw new PcbError('EXTERNAL_TOOL_FAILED', 'KiCad IPC helper returned invalid JSON.');
    }
    if (!isResponse(response))
      throw new PcbError('EXTERNAL_TOOL_FAILED', 'KiCad IPC helper returned an invalid envelope.');
    return response;
  }
}

export class KicadIpcQueryAdapter implements KicadIpcQueryPort {
  private instances = new Map<
    string,
    { endpoint: string; token?: string; mode: 'gui' | 'headless' }
  >();

  public constructor(
    private readonly transport: KicadIpcTransport,
    private readonly options: {
      environment?: NodeJS.ProcessEnv;
      socketRoot?: string;
    } = {},
  ) {}

  public async discover(selectedInstanceId?: string) {
    const environment = this.options.environment ?? process.env;
    const socketRoot = this.options.socketRoot ?? '/tmp/kicad';
    const endpoints = new Map<string, { token?: string; mode: 'gui' | 'headless' }>();
    const environmentSocket = environment['KICAD_API_SOCKET'];
    if (environmentSocket)
      endpoints.set(environmentSocket, {
        ...(environment['KICAD_API_TOKEN'] ? { token: environment['KICAD_API_TOKEN'] } : {}),
        mode: environment['KICAD_API_MODE'] === 'headless' ? 'headless' : 'gui',
      });
    try {
      for (const name of await readdir(socketRoot))
        if (/^api(?:-\d+)?\.sock$/.test(name) && !endpoints.has(join(socketRoot, name)))
          endpoints.set(join(socketRoot, name), { mode: 'gui' });
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT'))
        throw error;
    }
    this.instances = new Map(
      [...endpoints.entries()].map(([endpoint, value]) => [
        instanceId(endpoint),
        { endpoint, ...value },
      ]),
    );
    if (selectedInstanceId && !this.instances.has(selectedInstanceId))
      throw new PcbError(
        'INVALID_REQUEST',
        `KiCad IPC instance does not exist: ${selectedInstanceId}.`,
      );
    const selected =
      selectedInstanceId ?? (this.instances.size === 1 ? [...this.instances.keys()][0] : undefined);
    return {
      schemaVersion: '1.0' as const,
      instances: [...this.instances.entries()]
        .map(([id, value]) => ({
          instanceId: id,
          endpointFingerprint: fingerprint(value.endpoint),
          mode: value.mode,
          authenticationAvailable: Boolean(value.token),
          selected: id === selected,
        }))
        .sort((a, b) => a.instanceId.localeCompare(b.instanceId)),
      selectionRequired: this.instances.size > 1 && !selectedInstanceId,
      tokenRedacted: true as const,
    };
  }

  public async execute(request: {
    instanceId?: string;
    operation: KicadIpcQueryOperation;
    timeoutMs: number;
    retries: number;
  }): Promise<KicadIpcQueryResult> {
    if (!Number.isInteger(request.retries) || request.retries < 0 || request.retries > 5)
      throw new PcbError('INVALID_REQUEST', 'IPC retries must be between 0 and 5.');
    if (
      !Number.isInteger(request.timeoutMs) ||
      request.timeoutMs < 100 ||
      request.timeoutMs > 60_000
    )
      throw new PcbError('INVALID_REQUEST', 'IPC timeout must be between 100 and 60000 ms.');
    const discovery = await this.discover(request.instanceId);
    if (discovery.selectionRequired)
      throw new PcbError(
        'INVALID_REQUEST',
        'Multiple KiCad IPC instances are running; select an explicit instanceId.',
      );
    const selected = discovery.instances.find((instance) => instance.selected);
    if (!selected)
      throw new PcbError('CAPABILITY_UNAVAILABLE', 'No KiCad IPC instance is available.');
    const connection = this.instances.get(selected.instanceId)!;
    if (!connection.token)
      throw new PcbError(
        'CAPABILITY_UNAVAILABLE',
        'The selected KiCad instance has no available authentication token.',
      );
    let response: KicadIpcTransportResponse | undefined;
    let attempts = 0;
    for (; attempts <= request.retries; attempts += 1) {
      response = await this.transport.exchange({
        endpoint: connection.endpoint,
        token: connection.token,
        operation: request.operation,
        timeoutMs: request.timeoutMs,
      });
      if (response.status === 'ok') break;
    }
    if (!response || response.status === 'busy')
      throw new PcbError(
        'OPERATION_TIMEOUT',
        `KiCad remained busy after ${attempts} IPC attempt(s).`,
      );
    negotiate(response.apiVersion, response.kicadVersion, connection.mode);
    return {
      schemaVersion: '1.0',
      instanceId: selected.instanceId,
      operation: request.operation,
      apiVersion: response.apiVersion,
      kicadVersion: response.kicadVersion,
      attempts: attempts + 1,
      data: response.data ?? null,
    };
  }
}

function negotiate(apiVersion: string, kicadVersion: string, mode: 'gui' | 'headless'): void {
  const apiMajor = Number(apiVersion.split('.')[0]);
  const kicadMajor = Number(kicadVersion.split('.')[0]);
  if (apiMajor !== 1 || !Number.isInteger(kicadMajor) || kicadMajor < 9)
    throw new PcbError(
      'CAPABILITY_UNAVAILABLE',
      `Unsupported KiCad IPC version combination: API ${apiVersion}, KiCad ${kicadVersion}.`,
    );
  if (mode === 'headless' && kicadMajor < 11)
    throw new PcbError(
      'CAPABILITY_UNAVAILABLE',
      `Headless KiCad IPC requires KiCad 11 or newer; detected ${kicadVersion}.`,
    );
}

function isResponse(value: unknown): value is KicadIpcTransportResponse {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    (record['status'] === 'ok' || record['status'] === 'busy') &&
    typeof record['apiVersion'] === 'string' &&
    typeof record['kicadVersion'] === 'string'
  );
}
function instanceId(endpoint: string): string {
  return `ipc:${createHash('sha256').update(endpoint).digest('hex').slice(0, 16)}`;
}
function fingerprint(endpoint: string): string {
  return `sha256:${createHash('sha256').update(endpoint).digest('hex')}`;
}
