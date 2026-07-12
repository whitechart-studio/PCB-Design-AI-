import type { CheckReport, ProjectSummary } from '@pcb/contracts';
import type { PcbAutomationPort } from '../ports/pcb-automation-port.js';

export class PcbService {
  constructor(private readonly adapter: PcbAutomationPort) {}
  inspectProject(path: string): Promise<ProjectSummary> {
    return this.adapter.inspectProject(path);
  }
  runErc(path: string): Promise<CheckReport> {
    return this.adapter.runErc(path);
  }
  runDrc(path: string): Promise<CheckReport> {
    return this.adapter.runDrc(path);
  }
}
