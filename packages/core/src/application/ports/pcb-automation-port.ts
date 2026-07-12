import type {
  CheckFailurePolicy,
  CheckReport,
  ProjectSummary,
  RuntimeCapabilityReport,
} from '@pcb/contracts';

export interface PcbAutomationPort {
  discoverCapabilities(): Promise<RuntimeCapabilityReport>;
  inspectProject(path: string): Promise<ProjectSummary>;
  runErc(path: string, failOn?: CheckFailurePolicy): Promise<CheckReport>;
  runDrc(path: string, failOn?: CheckFailurePolicy): Promise<CheckReport>;
}
