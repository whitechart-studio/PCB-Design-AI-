import { describe, expect, it, vi } from 'vitest';
import type { GuardedEditRequest, KicadIpcDiscoveryReport } from '@pcb/contracts';
import type { KicadIpcPort } from '../ports/kicad-ipc-port.js';
import { GuardedEditService } from './guarded-edit-service.js';

const request: GuardedEditRequest = {
  schemaVersion: '1.0',
  transactionId: 'edit:main',
  target: { kind: 'schematic', path: 'design/main.kicad_sch' },
  ipc: { instanceId: 'kicad-main', timeoutMs: 1000 },
  operations: [{ op: 'set-property', target: 'U1.Value', value: 'TPS62840' }],
  validation: { required: true },
  approval: { approved: false },
  idempotencyKey: 'idem:main',
  sourceRevision: 'abc123',
};

describe('GuardedEditService', () => {
  it('previews without mutating before approval', async () => {
    const ipc = ipcPort();
    const service = createService(ipc, request);

    const plan = await service.preview('edit.yaml');

    expect(plan).toMatchObject({
      transactionId: 'edit:main',
      approved: false,
      noMutationBeforeApproval: true,
      selectedInstanceId: 'kicad-main',
    });
    expect(ipc.applyOperations).not.toHaveBeenCalled();
    expect(ipc.snapshot).not.toHaveBeenCalled();
  });

  it('refuses apply before approval', async () => {
    const ipc = ipcPort();
    const service = createService(ipc, request);

    await expect(service.apply('edit.yaml')).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(ipc.applyOperations).not.toHaveBeenCalled();
  });

  it('applies approved edits and replays idempotent results', async () => {
    const ipc = ipcPort();
    const service = createService(ipc, {
      ...request,
      approval: { approved: true, actor: 'agent' },
    });

    const first = await service.apply('edit.yaml');
    const second = await service.apply('edit.yaml');

    expect(first).toMatchObject({
      phase: 'applied',
      applied: true,
      validationPassed: true,
      rolledBack: false,
    });
    expect(second.phase).toBe('replayed');
    expect(ipc.applyOperations).toHaveBeenCalledTimes(1);
  });

  it('rolls back when validation fails', async () => {
    const ipc = ipcPort({ validationPassed: false });
    const service = createService(ipc, { ...request, approval: { approved: true } });

    const result = await service.apply('edit.yaml');

    expect(result).toMatchObject({
      phase: 'rolled-back',
      applied: false,
      validationPassed: false,
      rolledBack: true,
    });
    expect(ipc.rollback).toHaveBeenCalledWith('kicad-main', expect.stringMatching(/^snapshot:/));
  });

  it('requires explicit selection when multiple IPC instances exist', async () => {
    const ipc = ipcPort({
      discovery: discovery([
        { id: 'kicad-a', busy: false },
        { id: 'kicad-b', busy: false },
      ]),
    });
    const service = createService(ipc, {
      ...request,
      ipc: { timeoutMs: 1000 },
    });

    await expect(service.preview('edit.yaml')).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });
});

function createService(ipc: KicadIpcPort, editRequest: GuardedEditRequest) {
  return new GuardedEditService(
    { load: vi.fn(() => Promise.resolve(editRequest)) },
    ipc,
    'test-version',
  );
}

function ipcPort(
  options: { validationPassed?: boolean; discovery?: KicadIpcDiscoveryReport } = {},
) {
  return {
    discover: vi.fn(() =>
      Promise.resolve(options.discovery ?? discovery([{ id: 'kicad-main', busy: false }])),
    ),
    negotiate: vi.fn(() =>
      Promise.resolve({
        instance: discovery([{ id: 'kicad-main', busy: false }]).instances[0]!,
        protocolVersion: 'kicad-ipc-v1',
        timeoutMs: 1000,
      }),
    ),
    snapshot: vi.fn(() => Promise.resolve({ snapshotRef: 'snapshot:abc' })),
    applyOperations: vi.fn(() => Promise.resolve()),
    validate: vi.fn(() =>
      Promise.resolve({
        passed: options.validationPassed ?? true,
        findings:
          options.validationPassed === false
            ? [
                {
                  code: 'BAD_EDIT',
                  severity: 'error' as const,
                  message: 'bad edit',
                  remediation: 'fix edit',
                },
              ]
            : [],
      }),
    ),
    rollback: vi.fn(() => Promise.resolve()),
  } satisfies KicadIpcPort;
}

function discovery(instances: Array<{ id: string; busy: boolean }>): KicadIpcDiscoveryReport {
  return {
    schemaVersion: '1.0',
    selectedInstanceId: instances.length === 1 ? instances[0]!.id : undefined,
    instances: instances.map((instance) => ({
      id: instance.id,
      endpoint: `ipc://${instance.id}`,
      version: '9.0.7',
      capabilities: ['snapshot', 'apply-operations', 'validate', 'rollback'],
      busy: instance.busy,
    })),
    findings: [],
    reportHash: `sha256:${'a'.repeat(64)}`,
  };
}
