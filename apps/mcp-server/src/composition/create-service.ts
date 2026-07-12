import { KicadCliAdapter } from '@pcb/adapter-kicad';
import { PcbService } from '@pcb/core';
import { SafeProcessRunner, WorkspaceBoundary } from '@pcb/infrastructure';

export function createPcbService(): PcbService {
  const workspace = new WorkspaceBoundary(process.env['PCB_WORKSPACE'] ?? process.cwd(), {
    writeRoots: [process.env['PCB_OUTPUT_ROOT'] ?? 'artifacts'],
  });
  return new PcbService(new KicadCliAdapter(new SafeProcessRunner(), { workspace }));
}
