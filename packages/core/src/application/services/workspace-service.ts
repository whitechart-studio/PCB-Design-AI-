import type { WorkspaceAccess, WorkspaceCheckReport } from '@pcb/contracts';
import type { WorkspacePolicyPort } from '../ports/workspace-policy-port.js';

export class WorkspaceService {
  constructor(private readonly policy: WorkspacePolicyPort) {}

  async check(path: string, access: WorkspaceAccess): Promise<WorkspaceCheckReport> {
    try {
      if (access === 'read') await this.policy.authorizeRead(path);
      else await this.policy.authorizeWrite(path);
      return { schemaVersion: '1.0', allowed: true, access, path };
    } catch (error) {
      return {
        schemaVersion: '1.0',
        allowed: false,
        access,
        path,
        diagnostic: error instanceof Error ? error.message : 'Workspace authorization failed.',
      };
    }
  }
}
