import { KicadCliAdapter } from '@pcb/adapter-kicad';
import { PcbService, WorkspaceService } from '@pcb/core';
import { SafeProcessRunner, WorkspaceBoundary } from '@pcb/infrastructure';

export function createPcbService(): PcbService {
  return new PcbService(
    new KicadCliAdapter(new SafeProcessRunner(), { workspace: createWorkspaceBoundary() }),
  );
}

export function createWorkspaceService(): WorkspaceService {
  return new WorkspaceService(createWorkspaceBoundary());
}

function createWorkspaceBoundary(): WorkspaceBoundary {
  return new WorkspaceBoundary(process.env['PCB_WORKSPACE'] ?? process.cwd(), {
    writeRoots: [process.env['PCB_OUTPUT_ROOT'] ?? 'artifacts'],
  });
}
