import { describe, expect, it, vi } from 'vitest';
import { ProductionKicadIpcAdapter } from './production-kicad-ipc-adapter.js';
import type { ProcessKicadIpcBridgeTransport } from './kicad-ipc-bridge-transport.js';
import type { KicadBridgeRequest } from './kicad-ipc-bridge-transport.js';

const environment = {
  KICAD_API_SOCKET: '/private/runtime/api.sock',
  KICAD_API_TOKEN: 'top-secret',
};

function transport() {
  type Input = Parameters<ProcessKicadIpcBridgeTransport['exchange']>[0];
  const requests: KicadBridgeRequest[] = [];
  return {
    requests,
    exchange: vi.fn().mockImplementation(({ request }: Input) => {
      requests.push(request);
      return Promise.resolve({
        status: 'ok' as const,
        apiVersion: '1.0',
        kicadVersion: '9.0.7',
        data:
          request.operation === 'get-open-documents'
            ? { documents: [{ type: 'board', path: '/workspace/design.kicad_pcb' }] }
            : request.operation === 'transaction'
              ? {
                  snapshotRef: 'snapshot:sha256:abc',
                  validationPassed: true,
                  rolledBack: false,
                  findings: [],
                }
              : { compatible: true },
      });
    }),
  };
}

describe('ProductionKicadIpcAdapter', () => {
  it('discovers an authenticated live endpoint without exposing endpoint or token', async () => {
    const adapter = new ProductionKicadIpcAdapter(transport(), { environment });
    const report = await adapter.discover();
    expect(report.instances).toHaveLength(1);
    expect(report.instances[0]).toMatchObject({
      version: '9.0.7',
      projectPath: '/workspace/design.kicad_pcb',
    });
    expect(JSON.stringify(report)).not.toContain('top-secret');
    expect(JSON.stringify(report)).not.toContain('/private/runtime');
  });

  it('fails closed when no authenticated endpoint is available', async () => {
    const report = await new ProductionKicadIpcAdapter(transport(), { environment: {} }).discover();
    expect(report.instances).toEqual([]);
    expect(report.findings[0]?.code).toBe('KICAD_IPC_AUTHENTICATED_ENDPOINT_MISSING');
  });

  it('matches project paths exactly instead of accepting path prefixes', async () => {
    const adapter = new ProductionKicadIpcAdapter(transport(), { environment });
    const report = await adapter.discover({ projectPath: '/workspace/design' });
    expect(report.instances).toEqual([]);
    expect(report.findings[0]?.code).toBe('KICAD_IPC_INSTANCE_NOT_FOUND');
  });

  it('executes mutation and validation as one bridge transaction', async () => {
    const bridge = transport();
    const adapter = new ProductionKicadIpcAdapter(bridge, { environment });
    const report = await adapter.discover();
    const id = report.instances[0]!.id;
    await adapter.negotiate(id, 500);
    await expect(
      adapter.executeTransaction(
        id,
        '/workspace/design.kicad_pcb',
        [{ op: 'set-property', target: 'U1.Value', value: 'TPS62840' }],
        'idem:test',
        1_000,
      ),
    ).resolves.toMatchObject({ validation: { passed: true }, rolledBack: false });
    expect(bridge.requests.at(-1)).toMatchObject({
      operation: 'transaction',
      idempotencyKey: 'idem:test',
    });
  });
});
