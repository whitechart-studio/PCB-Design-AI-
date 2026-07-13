import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import type {
  GuardedEditOperation,
  KicadIpcDiscoveryReport,
  KicadIpcInstance,
} from '@pcb/contracts';
import { kicadIpcDiscoveryReportSchema } from '@pcb/contracts';
import {
  PcbError,
  type KicadIpcDiscoveryRequest,
  type KicadIpcPort,
  type KicadIpcTransactionResult,
} from '@pcb/core';
import type { KicadBridgeResponse } from './kicad-ipc-bridge-transport.js';
import type { ProcessKicadIpcBridgeTransport } from './kicad-ipc-bridge-transport.js';

type Connection = { endpoint: string; token: string; instance: KicadIpcInstance };

export class ProductionKicadIpcAdapter implements KicadIpcPort {
  private connections = new Map<string, Connection>();

  public constructor(
    private readonly transport: Pick<ProcessKicadIpcBridgeTransport, 'exchange'>,
    private readonly options: { environment?: NodeJS.ProcessEnv } = {},
  ) {}

  public async discover(request: KicadIpcDiscoveryRequest = {}): Promise<KicadIpcDiscoveryReport> {
    const environment = this.options.environment ?? process.env;
    const endpoint = environment['KICAD_API_SOCKET'];
    const token = request.token ?? environment['KICAD_API_TOKEN'];
    const findings = [];
    this.connections.clear();
    if (!endpoint || !token) {
      findings.push({
        code: 'KICAD_IPC_AUTHENTICATED_ENDPOINT_MISSING',
        severity: 'error' as const,
        message: 'No authenticated KiCad IPC endpoint is available.',
        remediation:
          'Launch the tool as a KiCad API plugin or set KICAD_API_SOCKET and KICAD_API_TOKEN.',
      });
    } else {
      const id = instanceId(endpoint);
      if (!request.instanceId || request.instanceId === id) {
        const response = await this.transport.exchange({
          endpoint,
          token,
          request: { operation: 'get-open-documents' },
          timeoutMs: 2_000,
        });
        const projectPath = openBoardPath(response);
        if (
          !request.projectPath ||
          (projectPath && matchesProject(projectPath, request.projectPath))
        ) {
          const instance: KicadIpcInstance = {
            id,
            endpoint: `sha256:${hash(endpoint)}`,
            ...(projectPath ? { projectPath } : {}),
            version: response.kicadVersion,
            capabilities: ['snapshot', 'apply-operations', 'validate', 'rollback'],
            busy: response.status === 'busy',
          };
          this.connections.set(id, { endpoint, token, instance });
        }
      }
    }
    const instances = [...this.connections.values()].map(({ instance }) => instance);
    if (instances.length === 0 && findings.length === 0)
      findings.push({
        code: 'KICAD_IPC_INSTANCE_NOT_FOUND',
        severity: 'error' as const,
        message: 'The authenticated KiCad IPC instance did not match the request.',
        remediation: 'Open the requested PCB and use the discovered instance identifier.',
      });
    const base = {
      schemaVersion: '1.0' as const,
      ...(request.instanceId ? { requestedInstanceId: request.instanceId } : {}),
      ...(instances.length === 1 ? { selectedInstanceId: instances[0]!.id } : {}),
      instances,
      findings,
    };
    return kicadIpcDiscoveryReportSchema.parse({
      ...base,
      reportHash: `sha256:${hash(canonical(base))}`,
    });
  }

  public async negotiate(instanceIdValue: string, timeoutMs: number) {
    const connection = this.requireConnection(instanceIdValue);
    const response = await this.transport.exchange({
      endpoint: connection.endpoint,
      token: connection.token,
      request: { operation: 'get-version' },
      timeoutMs,
    });
    if (response.status === 'busy')
      throw new PcbError('OPERATION_TIMEOUT', `KiCad IPC instance ${instanceIdValue} is busy.`);
    const major = Number(response.kicadVersion.split('.')[0]);
    if (!Number.isInteger(major) || major < 9)
      throw new PcbError(
        'CAPABILITY_UNAVAILABLE',
        `KiCad ${response.kicadVersion} does not support the production IPC bridge.`,
      );
    return { instance: connection.instance, protocolVersion: response.apiVersion, timeoutMs };
  }

  public async executeTransaction(
    instanceIdValue: string,
    targetPath: string,
    operations: GuardedEditOperation[],
    idempotencyKey: string,
    timeoutMs: number,
  ): Promise<KicadIpcTransactionResult> {
    const connection = this.requireConnection(instanceIdValue);
    const response = await this.transport.exchange({
      endpoint: connection.endpoint,
      token: connection.token,
      request: { operation: 'transaction', targetPath, idempotencyKey, edits: operations },
      timeoutMs,
    });
    const data = response.data as Record<string, unknown> | undefined;
    if (
      !data ||
      typeof data['snapshotRef'] !== 'string' ||
      typeof data['validationPassed'] !== 'boolean'
    )
      throw new PcbError(
        'EXTERNAL_TOOL_FAILED',
        'KiCad IPC bridge returned an invalid transaction result.',
      );
    return {
      snapshotRef: data['snapshotRef'],
      validation: {
        passed: data['validationPassed'],
        findings: Array.isArray(data['findings'])
          ? (data['findings'] as KicadIpcTransactionResult['validation']['findings'])
          : [],
      },
      rolledBack: data['rolledBack'] === true,
    };
  }

  public snapshot(): Promise<{ snapshotRef: string }> {
    return this.atomicOnly();
  }
  public applyOperations(): Promise<void> {
    return this.atomicOnly();
  }
  public validate(): Promise<never> {
    return this.atomicOnly();
  }
  public rollback(): Promise<void> {
    return this.atomicOnly();
  }

  private atomicOnly(): Promise<never> {
    return Promise.reject(
      new PcbError(
        'CAPABILITY_UNAVAILABLE',
        'Production IPC mutations must use one atomic transaction.',
      ),
    );
  }

  private requireConnection(id: string): Connection {
    const connection = this.connections.get(id);
    if (!connection)
      throw new PcbError('CAPABILITY_UNAVAILABLE', `KiCad IPC instance ${id} is not connected.`);
    return connection;
  }
}

function openBoardPath(response: KicadBridgeResponse): string | undefined {
  const data = response.data as { documents?: Array<{ path?: unknown }> } | undefined;
  const path = data?.documents?.[0]?.path;
  return typeof path === 'string' ? path : undefined;
}
function instanceId(endpoint: string): string {
  return `ipc:${hash(endpoint).slice(0, 16)}`;
}
function matchesProject(openBoardPath: string, requestedPath: string): boolean {
  const board = resolve(openBoardPath);
  const requested = resolve(requestedPath);
  return board === requested || dirname(board) === requested;
}
function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
