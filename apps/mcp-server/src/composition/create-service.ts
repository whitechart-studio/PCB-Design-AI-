import {
  KicadBoardReader,
  KicadCliAdapter,
  KicadManufacturingExporter,
  KicadMechanicalArtifactExporter,
  KicadSchematicReader,
} from '@pcb/adapter-kicad';
import {
  ComponentGovernanceService,
  ComponentSelectionService,
  BoardService,
  EngineeringErcService,
  KnowledgeService,
  LibraryValidationService,
  PcbService,
  RequirementsPolicyService,
  RoutingRuleService,
  ManufacturingDrcService,
  BoardAnalysisService,
  ManufacturingExportService,
  MechanicalReviewService,
  SchematicService,
  SystemArchitectureService,
} from '@pcb/core';
import {
  FileKnowledgeStore,
  FileGovernanceStore,
  SafeProcessRunner,
  StructuredDocumentLoader,
  WorkspaceAssetReader,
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
export function createLibraryValidationService(): LibraryValidationService {
  const workspace = createWorkspace();
  return new LibraryValidationService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceAssetReader(workspace),
  );
}

export function createComponentGovernanceService(): ComponentGovernanceService {
  const workspace = createWorkspace();
  return new ComponentGovernanceService(
    new StructuredDocumentLoader(workspace),
    new FileGovernanceStore(
      workspace,
      `${process.env['PCB_GOVERNANCE_ROOT'] ?? '.pcb/governance'}/promotions.json`,
    ),
  );
}

export function createComponentSelectionService(): ComponentSelectionService {
  return new ComponentSelectionService(new StructuredDocumentLoader(createWorkspace()));
}

export function createSchematicService(): SchematicService {
  const workspace = createWorkspace();
  return new SchematicService(new KicadSchematicReader(new WorkspaceAssetReader(workspace)));
}

export function createEngineeringErcService(): EngineeringErcService {
  const workspace = createWorkspace();
  return new EngineeringErcService(
    new SchematicService(new KicadSchematicReader(new WorkspaceAssetReader(workspace))),
    new StructuredDocumentLoader(workspace),
  );
}

export function createBoardService(): BoardService {
  const workspace = createWorkspace();
  return new BoardService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
  );
}

export function createRoutingRuleService(): RoutingRuleService {
  const workspace = createWorkspace();
  return new RoutingRuleService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
  );
}

export function createManufacturingDrcService(): ManufacturingDrcService {
  const workspace = createWorkspace();
  return new ManufacturingDrcService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
  );
}

export function createBoardAnalysisService(): BoardAnalysisService {
  const workspace = createWorkspace();
  return new BoardAnalysisService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
  );
}

export function createManufacturingExportService(): ManufacturingExportService {
  const workspace = createWorkspace();
  return new ManufacturingExportService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
    new KicadManufacturingExporter(new SafeProcessRunner(), workspace),
  );
}

export function createMechanicalReviewService(): MechanicalReviewService {
  const workspace = createWorkspace();
  return new MechanicalReviewService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
    new KicadMechanicalArtifactExporter(new SafeProcessRunner(), workspace),
  );
}

function createWorkspace(): WorkspaceBoundary {
  return new WorkspaceBoundary(process.env['PCB_WORKSPACE'] ?? process.cwd(), {
    writeRoots: [
      process.env['PCB_OUTPUT_ROOT'] ?? 'artifacts',
      process.env['PCB_KNOWLEDGE_ROOT'] ?? '.pcb/knowledge',
      process.env['PCB_GOVERNANCE_ROOT'] ?? '.pcb/governance',
    ],
  });
}
