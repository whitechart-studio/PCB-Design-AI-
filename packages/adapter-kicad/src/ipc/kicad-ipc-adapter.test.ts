import { describe, expect, it } from 'vitest';
import type { KicadIpcInstance } from '@pcb/contracts';
import { KicadIpcAdapter } from './kicad-ipc-adapter.js';

const instance: KicadIpcInstance = {
  id: 'kicad-main',
  endpoint: 'ipc://main',
  projectPath: 'project.kicad_pro',
  version: '9.0.7',
  capabilities: ['snapshot', 'apply-operations', 'validate', 'rollback'],
  busy: false,
};

describe('KicadIpcAdapter', () => {
  it('discovers instances with token fingerprints but never token values', async () => {
    const adapter = new KicadIpcAdapter([instance]);

    const report = await adapter.discover({ token: 'super-secret' });

    expect(report.instances[0]?.id).toBe('kicad-main');
    expect(report.instances[0]?.tokenFingerprint).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(report)).not.toContain('super-secret');
  });

  it('requires explicit instance matching during discovery', async () => {
    const adapter = new KicadIpcAdapter([instance]);

    const report = await adapter.discover({ instanceId: 'missing' });

    expect(report.instances).toEqual([]);
    expect(report.findings).toEqual([
      expect.objectContaining({ code: 'KICAD_IPC_INSTANCE_NOT_FOUND' }),
    ]);
  });

  it('reports busy and timeout negotiation behavior', async () => {
    const busy = new KicadIpcAdapter([{ ...instance, busy: true }]);
    await expect(busy.negotiate('kicad-main', 100)).rejects.toMatchObject({
      code: 'OPERATION_TIMEOUT',
    });

    const slow = new KicadIpcAdapter([{ ...instance, simulatedLatencyMs: 200 }]);
    await expect(slow.negotiate('kicad-main', 100)).rejects.toMatchObject({
      code: 'OPERATION_TIMEOUT',
    });
  });
});
