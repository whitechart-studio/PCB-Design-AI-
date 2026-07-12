import type { CheckReport, ProjectSummary } from '@pcb/contracts';

export interface PcbAutomationPort {
  inspectProject(path: string): Promise<ProjectSummary>;
  runErc(path: string): Promise<CheckReport>;
  runDrc(path: string): Promise<CheckReport>;
}
