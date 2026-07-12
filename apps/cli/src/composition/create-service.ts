import { KicadCliAdapter } from '@pcb/adapter-kicad';
import { KnowledgeService, PcbService, WorkspaceService } from '@pcb/core';
import { FileKnowledgeStore, SafeProcessRunner, WorkspaceBoundary } from '@pcb/infrastructure';

export function createPcbService(): PcbService {
  return new PcbService(
    new KicadCliAdapter(new SafeProcessRunner(), { workspace: createWorkspaceBoundary() }),
  );
}

export function createWorkspaceService(): WorkspaceService {
  return new WorkspaceService(createWorkspaceBoundary());
}

export function createKnowledgeService(): KnowledgeService {
  const root = process.env['PCB_KNOWLEDGE_ROOT'] ?? '.pcb/knowledge';
  return new KnowledgeService(new FileKnowledgeStore(createWorkspaceBoundary(), root));
}

function createWorkspaceBoundary(): WorkspaceBoundary {
  return new WorkspaceBoundary(process.env['PCB_WORKSPACE'] ?? process.cwd(), {
    writeRoots: [
      process.env['PCB_OUTPUT_ROOT'] ?? 'artifacts',
      process.env['PCB_KNOWLEDGE_ROOT'] ?? '.pcb/knowledge',
    ],
  });
}
