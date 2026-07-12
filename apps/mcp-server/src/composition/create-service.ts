import { KicadCliAdapter } from '@pcb/adapter-kicad';
import {
  KnowledgeService,
  PcbService,
  RequirementsPolicyService,
  SystemArchitectureService,
} from '@pcb/core';
import {
  FileKnowledgeStore,
  SafeProcessRunner,
  StructuredDocumentLoader,
  WorkspaceBoundary,
} from '@pcb/infrastructure';

export function createPcbService(): PcbService {
  const workspace = createWorkspace();
  return new PcbService(new KicadCliAdapter(new SafeProcessRunner(), { workspace }));
}

export function createKnowledgeService(): KnowledgeService {
  const root = process.env['PCB_KNOWLEDGE_ROOT'] ?? '.pcb/knowledge';
  return new KnowledgeService(new FileKnowledgeStore(createWorkspace(), root));
}

export function createRequirementsPolicyService(): RequirementsPolicyService {
  return new RequirementsPolicyService(new StructuredDocumentLoader(createWorkspace()));
}

export function createSystemArchitectureService(): SystemArchitectureService {
  const documents = new StructuredDocumentLoader(createWorkspace());
  return new SystemArchitectureService(new RequirementsPolicyService(documents), documents);
}

function createWorkspace(): WorkspaceBoundary {
  return new WorkspaceBoundary(process.env['PCB_WORKSPACE'] ?? process.cwd(), {
    writeRoots: [
      process.env['PCB_OUTPUT_ROOT'] ?? 'artifacts',
      process.env['PCB_KNOWLEDGE_ROOT'] ?? '.pcb/knowledge',
    ],
  });
}
