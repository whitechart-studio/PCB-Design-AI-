import type { CheckReport, ProjectSummary, RuntimeCapabilityReport } from '@pcb/contracts';

export interface PcbAutomationPort {
  discoverCapabilities(): Promise<RuntimeCapabilityReport>;
  inspectProject(path: string): Promise<ProjectSummary>;
  runErc(path: string): Promise<CheckReport>;
  runDrc(path: string): Promise<CheckReport>;
}
