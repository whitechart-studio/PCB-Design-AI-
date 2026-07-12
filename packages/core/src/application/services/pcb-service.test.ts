import { describe, expect, it, vi } from 'vitest';
import { PcbService } from './pcb-service.js';
import type { PcbAutomationPort } from '../ports/pcb-automation-port.js';

describe('PcbService', () => {
  it('delegates use cases to the automation port', async () => {
    const report = {
      kind: 'erc' as const,
      source: '/board',
      passed: true,
      findings: [],
      generatedAt: new Date().toISOString(),
    };
    const adapter: PcbAutomationPort = {
      discoverCapabilities: vi.fn().mockResolvedValue({ status: 'ready' }),
      inspectProject: vi
        .fn()
        .mockResolvedValue({ projectPath: '/p', projectName: 'p', files: [], kicadVersion: '9' }),
      runErc: vi.fn().mockResolvedValue(report),
      runDrc: vi.fn().mockResolvedValue({ ...report, kind: 'drc' }),
    };
    const service = new PcbService(adapter);
    expect((await service.discoverCapabilities()).status).toBe('ready');
    expect((await service.inspectProject('/p')).projectName).toBe('p');
    expect((await service.runErc('/s')).kind).toBe('erc');
    expect((await service.runDrc('/b')).kind).toBe('drc');
  });
});
