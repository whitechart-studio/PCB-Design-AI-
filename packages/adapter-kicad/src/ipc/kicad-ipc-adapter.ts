import { createHash } from 'node:crypto';
import {
  kicadIpcDiscoveryReportSchema,
  type GuardedEditOperation,
  type KicadIpcInstance,
} from '@pcb/contracts';
import {
  PcbError,
  type KicadIpcDiscoveryRequest,
  type KicadIpcNegotiation,
  type KicadIpcPort,
  type KicadIpcValidation,
} from '@pcb/core';

type ConfiguredInstance = KicadIpcInstance & {
  simulatedLatencyMs?: number;
  validationPassed?: boolean;
};

export class KicadIpcAdapter implements KicadIpcPort {
  private readonly applied = new Map<string, GuardedEditOperation[]>();

  public constructor(private readonly instances = configuredInstances()) {}

  public discover(request: KicadIpcDiscoveryRequest) {
    const tokenFingerprint = request.token ? (`sha256:${hash(request.token)}` as const) : undefined;
    const instances = this.instances
      .filter((instance) => !request.instanceId || instance.id === request.instanceId)
      .filter((instance) => !request.projectPath || instance.projectPath === request.projectPath)
      .map((instance) => publicInstance(instance, tokenFingerprint))
      .sort((left, right) => left.id.localeCompare(right.id));
    const findings =
      instances.length === 0
        ? [
            {
              code: 'KICAD_IPC_INSTANCE_NOT_FOUND',
              severity: 'error' as const,
              message: 'No configured KiCad IPC instance matched the discovery request.',
              remediation: 'Set KICAD_IPC_ENDPOINTS or choose an available instance ID.',
            },
          ]
        : [];
    const base = {
      schemaVersion: '1.0' as const,
      ...(request.instanceId ? { requestedInstanceId: request.instanceId } : {}),
      ...(instances.length === 1 ? { selectedInstanceId: instances[0]!.id } : {}),
      instances,
      findings,
    };
    return Promise.resolve(
      kicadIpcDiscoveryReportSchema.parse({
        ...base,
        reportHash: `sha256:${hash(canonical(base))}`,
      }),
    );
  }

  public negotiate(instanceId: string, timeoutMs: number): Promise<KicadIpcNegotiation> {
    const instance = this.requireInstance(instanceId);
    if (instance.busy)
      return Promise.reject(
        new PcbError('OPERATION_TIMEOUT', `KiCad IPC instance ${instanceId} is busy.`),
      );
    if ((instance.simulatedLatencyMs ?? 0) > timeoutMs)
      return Promise.reject(
        new PcbError('OPERATION_TIMEOUT', `KiCad IPC negotiation timed out for ${instanceId}.`),
      );
    if (!instance.version.startsWith('9.'))
      return Promise.reject(
        new PcbError(
          'CAPABILITY_UNAVAILABLE',
          `KiCad IPC version ${instance.version} is not supported.`,
        ),
      );
    return Promise.resolve({ instance, protocolVersion: 'kicad-ipc-v1', timeoutMs });
  }

  public snapshot(instanceId: string, targetPath: string): Promise<{ snapshotRef: string }> {
    this.requireCapability(instanceId, 'snapshot');
    return Promise.resolve({
      snapshotRef: `snapshot:${hash(`${instanceId}\u0000${targetPath}`).slice(0, 24)}`,
    });
  }

  public applyOperations(
    instanceId: string,
    targetPath: string,
    operations: GuardedEditOperation[],
    idempotencyKey: string,
  ): Promise<void> {
    this.requireCapability(instanceId, 'apply-operations');
    const key = `${idempotencyKey}:${targetPath}`;
    if (!this.applied.has(key)) this.applied.set(key, operations);
    return Promise.resolve();
  }

  public validate(instanceId: string, targetPath: string): Promise<KicadIpcValidation> {
    const instance = this.requireInstance(instanceId);
    this.requireCapability(instanceId, 'validate');
    const passed = instance.validationPassed ?? true;
    return Promise.resolve({
      passed,
      findings: passed
        ? []
        : [
            {
              code: 'KICAD_IPC_VALIDATION_FAILED',
              severity: 'error',
              message: `KiCad IPC validation failed for ${targetPath} on ${instanceId}.`,
              remediation: 'Inspect KiCad validation evidence before retrying the edit.',
            },
          ],
    });
  }

  public rollback(instanceId: string, snapshotRef: string): Promise<void> {
    this.requireCapability(instanceId, 'rollback');
    if (!snapshotRef.startsWith('snapshot:'))
      throw new PcbError('INVALID_REQUEST', `Invalid snapshot reference: ${snapshotRef}.`);
    return Promise.resolve();
  }

  private requireCapability(
    instanceId: string,
    capability: KicadIpcInstance['capabilities'][number],
  ) {
    const instance = this.requireInstance(instanceId);
    if (!instance.capabilities.includes(capability))
      throw new PcbError(
        'CAPABILITY_UNAVAILABLE',
        `KiCad IPC instance ${instanceId} does not support ${capability}.`,
      );
  }

  private requireInstance(instanceId: string): ConfiguredInstance {
    const instance = this.instances.find((item) => item.id === instanceId);
    if (!instance)
      throw new PcbError(
        'CAPABILITY_UNAVAILABLE',
        `KiCad IPC instance ${instanceId} is unavailable.`,
      );
    return instance;
  }
}

function configuredInstances(): ConfiguredInstance[] {
  const raw = process.env['KICAD_IPC_ENDPOINTS'];
  if (!raw) return [];
  const parsed = JSON.parse(raw) as ConfiguredInstance[];
  return parsed.map((instance) => ({
    ...instance,
    capabilities: [...instance.capabilities].sort(),
  }));
}

function publicInstance(
  instance: ConfiguredInstance,
  tokenFingerprint: `sha256:${string}` | undefined,
): KicadIpcInstance {
  return {
    id: instance.id,
    endpoint: instance.endpoint,
    ...(instance.projectPath ? { projectPath: instance.projectPath } : {}),
    version: instance.version,
    capabilities: instance.capabilities,
    busy: instance.busy,
    ...(tokenFingerprint ? { tokenFingerprint } : {}),
  };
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
