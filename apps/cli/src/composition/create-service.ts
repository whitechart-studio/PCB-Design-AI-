import { KicadCliAdapter } from '@pcb/adapter-kicad';
import {
  KnowledgeService,
  LibraryValidationService,
  PcbService,
  RequirementsPolicyService,
  SystemArchitectureService,
  WorkspaceService,
} from '@pcb/core';
import {
  FileKnowledgeStore,
  SafeProcessRunner,
  StructuredDocumentLoader,
  WorkspaceAssetReader,
  WorkspaceBoundary,
} from '@pcb/infrastructure';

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

export function createRequirementsPolicyService(): RequirementsPolicyService {
  return new RequirementsPolicyService(new StructuredDocumentLoader(createWorkspaceBoundary()));
}

export function createSystemArchitectureService(): SystemArchitectureService {
  const documents = new StructuredDocumentLoader(createWorkspaceBoundary());
  return new SystemArchitectureService(new RequirementsPolicyService(documents), documents);
}
export function createLibraryValidationService(): LibraryValidationService {
  const workspace = createWorkspaceBoundary();
  return new LibraryValidationService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceAssetReader(workspace),
  );
}

function createWorkspaceBoundary(): WorkspaceBoundary {
  return new WorkspaceBoundary(process.env['PCB_WORKSPACE'] ?? process.cwd(), {
    writeRoots: [
      process.env['PCB_OUTPUT_ROOT'] ?? 'artifacts',
      process.env['PCB_KNOWLEDGE_ROOT'] ?? '.pcb/knowledge',
    ],
  });
}
