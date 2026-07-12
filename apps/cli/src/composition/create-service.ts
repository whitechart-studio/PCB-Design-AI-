import { KicadCliAdapter } from '@pcb/adapter-kicad';
import { PcbService } from '@pcb/core';
import { SafeProcessRunner } from '@pcb/infrastructure';

export function createPcbService(): PcbService {
  return new PcbService(new KicadCliAdapter(new SafeProcessRunner()));
}
