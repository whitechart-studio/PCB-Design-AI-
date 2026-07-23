import {
  KicadBoardReader,
  KicadCliAdapter,
  ProductionKicadIpcAdapter,
  KicadLibraryCatalogReader,
  KicadManufacturingExporter,
  KicadMechanicalArtifactExporter,
  KicadIpcQueryAdapter,
  ProcessKicadIpcTransport,
  ProcessKicadIpcBridgeTransport,
  KicadSchematicReader,
  KicadSchematicWriter,
} from '@pcb/adapter-kicad';
import {
  ComponentGovernanceService,
  ComponentSelectionService,
  BoardService,
  EngineeringErcService,
  GeneratedSchematicValidationService,
  GuardedEditService,
  KnowledgeService,
  LibraryValidationService,
  PcbService,
  RequirementsPolicyService,
  RoutingRuleService,
  SecurityHardeningService,
  ManufacturingDrcService,
  BundleService,
  SchematicIntentService,
  SchematicDeveloperService,
  SchematicKnowledgeService,
  SchematicSymbolResolutionService,
  SchematicPatternService,
  SchematicQaService,
  SchematicResolverService,
  SchematicWriteService,
  BoardAnalysisService,
  ManufacturingExportService,
  ManufacturingJobsetService,
  MechanicalReviewService,
  OperationsService,
  PlacementService,
  ProjectSessionService,
  QualityGateService,
  RevisionDiffService,
  SchematicService,
  SystemArchitectureService,
  WorkspaceService,
  EditTransactionService,
  KicadIpcQueryService,
  LifecycleReadinessService,
} from '@pcb/core';
import {
  FileBundleStore,
  FileSchematicKnowledgeStore,
  FileKnowledgeStore,
  FileGovernanceStore,
  FileEditTransactionAdapter,
  SafeProcessRunner,
  StructuredDocumentLoader,
  WorkspaceAssetReader,
  WorkspaceAssetWriter,
  WorkspaceBoundary,
  WorkspaceResourceReader,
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

export function createBundleService(): BundleService {
  const workspace = createWorkspaceBoundary();
  return new BundleService(
    new StructuredDocumentLoader(workspace),
    new FileBundleStore(workspace, process.env['PCB_BUNDLE_ROOT'] ?? '.pcb/bundles'),
  );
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

export function createComponentGovernanceService(): ComponentGovernanceService {
  const workspace = createWorkspaceBoundary();
  return new ComponentGovernanceService(
    new StructuredDocumentLoader(workspace),
    new FileGovernanceStore(
      workspace,
      `${process.env['PCB_GOVERNANCE_ROOT'] ?? '.pcb/governance'}/promotions.json`,
    ),
  );
}

export function createComponentSelectionService(): ComponentSelectionService {
  return new ComponentSelectionService(new StructuredDocumentLoader(createWorkspaceBoundary()));
}

export function createSchematicService(): SchematicService {
  const workspace = createWorkspaceBoundary();
  return new SchematicService(new KicadSchematicReader(new WorkspaceAssetReader(workspace)));
}

export function createSchematicDeveloperService(): SchematicDeveloperService {
  return new SchematicDeveloperService();
}

export function createSchematicKnowledgeService(): SchematicKnowledgeService {
  const workspace = createWorkspaceBoundary();
  return new SchematicKnowledgeService(
    new KicadLibraryCatalogReader(new WorkspaceAssetReader(workspace)),
    new FileSchematicKnowledgeStore(
      workspace,
      `${process.env['PCB_SCHEMATIC_KB_ROOT'] ?? '.pcb/schematic-kb'}/catalog.json`,
    ),
    new KicadSchematicReader(new WorkspaceAssetReader(workspace)),
  );
}

export function createSchematicSymbolResolutionService(): SchematicSymbolResolutionService {
  const workspace = createWorkspaceBoundary();
  return new SchematicSymbolResolutionService(
    new StructuredDocumentLoader(workspace),
    new FileSchematicKnowledgeStore(
      workspace,
      `${process.env['PCB_SCHEMATIC_KB_ROOT'] ?? '.pcb/schematic-kb'}/catalog.json`,
    ),
  );
}

export function createSchematicIntentService(): SchematicIntentService {
  return new SchematicIntentService(new StructuredDocumentLoader(createWorkspaceBoundary()));
}

export function createSchematicResolverService(): SchematicResolverService {
  const workspace = createWorkspaceBoundary();
  return new SchematicResolverService(
    new FileSchematicKnowledgeStore(
      workspace,
      `${process.env['PCB_SCHEMATIC_KB_ROOT'] ?? '.pcb/schematic-kb'}/catalog.json`,
    ),
  );
}

export function createSchematicPatternService(): SchematicPatternService {
  const workspace = createWorkspaceBoundary();
  return new SchematicPatternService(
    new FileSchematicKnowledgeStore(
      workspace,
      `${process.env['PCB_SCHEMATIC_KB_ROOT'] ?? '.pcb/schematic-kb'}/catalog.json`,
    ),
  );
}

export function createSchematicQaService(): SchematicQaService {
  const workspace = createWorkspaceBoundary();
  const documents = new StructuredDocumentLoader(workspace);
  return new SchematicQaService(
    documents,
    new BundleService(
      documents,
      new FileBundleStore(workspace, process.env['PCB_BUNDLE_ROOT'] ?? '.pcb/bundles'),
    ),
    new WorkspaceAssetWriter(workspace),
  );
}

export function createSchematicWriteService(): SchematicWriteService {
  const workspace = createWorkspaceBoundary();
  return new SchematicWriteService(
    new StructuredDocumentLoader(workspace),
    new KicadSchematicWriter(new WorkspaceAssetWriter(workspace)),
    new FileSchematicKnowledgeStore(
      workspace,
      `${process.env['PCB_SCHEMATIC_KB_ROOT'] ?? '.pcb/schematic-kb'}/catalog.json`,
    ),
  );
}

export function createGeneratedSchematicValidationService(): GeneratedSchematicValidationService {
  const workspace = createWorkspaceBoundary();
  const kicad = new KicadCliAdapter(new SafeProcessRunner(), { workspace });
  return new GeneratedSchematicValidationService(
    new StructuredDocumentLoader(workspace),
    new SchematicService(new KicadSchematicReader(new WorkspaceAssetReader(workspace))),
    new WorkspaceAssetWriter(workspace),
    new PcbService(kicad),
    undefined,
    kicad,
  );
}

export function createGuardedEditService(): GuardedEditService {
  return new GuardedEditService(
    new StructuredDocumentLoader(createWorkspaceBoundary()),
    new ProductionKicadIpcAdapter(
      new ProcessKicadIpcBridgeTransport(
        new SafeProcessRunner(),
        process.env['KICAD_IPC_HELPER'] ?? 'pcb-kicad-ipc-bridge',
      ),
    ),
  );
}

export function createEngineeringErcService(): EngineeringErcService {
  const workspace = createWorkspaceBoundary();
  return new EngineeringErcService(
    new SchematicService(new KicadSchematicReader(new WorkspaceAssetReader(workspace))),
    new StructuredDocumentLoader(workspace),
  );
}

export function createBoardService(): BoardService {
  const workspace = createWorkspaceBoundary();
  return new BoardService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
  );
}

export function createRoutingRuleService(): RoutingRuleService {
  const workspace = createWorkspaceBoundary();
  return new RoutingRuleService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
  );
}

export function createManufacturingDrcService(): ManufacturingDrcService {
  const workspace = createWorkspaceBoundary();
  return new ManufacturingDrcService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
  );
}

export function createBoardAnalysisService(): BoardAnalysisService {
  const workspace = createWorkspaceBoundary();
  return new BoardAnalysisService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
  );
}

export function createManufacturingExportService(): ManufacturingExportService {
  const workspace = createWorkspaceBoundary();
  return new ManufacturingExportService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
    new KicadManufacturingExporter(new SafeProcessRunner(), workspace),
  );
}

export function createManufacturingJobsetService(): ManufacturingJobsetService {
  const workspace = createWorkspaceBoundary();
  return new ManufacturingJobsetService(
    new StructuredDocumentLoader(workspace),
    new ManufacturingExportService(
      new KicadBoardReader(new WorkspaceAssetReader(workspace)),
      new StructuredDocumentLoader(workspace),
      new KicadManufacturingExporter(new SafeProcessRunner(), workspace),
    ),
    new WorkspaceAssetReader(workspace),
    new WorkspaceAssetWriter(workspace),
  );
}

export function createQualityGateService(): QualityGateService {
  const workspace = createWorkspaceBoundary();
  return new QualityGateService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceAssetReader(workspace),
  );
}

export function createLifecycleReadinessService(): LifecycleReadinessService {
  const workspace = createWorkspaceBoundary();
  return new LifecycleReadinessService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceAssetReader(workspace),
  );
}

export function createOperationsService(): OperationsService {
  const workspace = createWorkspaceBoundary();
  return new OperationsService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceAssetReader(workspace),
  );
}

export function createSecurityHardeningService(): SecurityHardeningService {
  const workspace = createWorkspaceBoundary();
  return new SecurityHardeningService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceAssetReader(workspace),
  );
}

export function createMechanicalReviewService(): MechanicalReviewService {
  const workspace = createWorkspaceBoundary();
  return new MechanicalReviewService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
    new KicadMechanicalArtifactExporter(new SafeProcessRunner(), workspace),
  );
}

export function createPlacementService(): PlacementService {
  const workspace = createWorkspaceBoundary();
  return new PlacementService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
  );
}

export function createProjectSessionService(): ProjectSessionService {
  const workspace = createWorkspaceBoundary();
  return new ProjectSessionService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceResourceReader(workspace),
  );
}

export function createRevisionDiffService(): RevisionDiffService {
  const workspace = createWorkspaceBoundary();
  return new RevisionDiffService(
    new KicadSchematicReader(new WorkspaceAssetReader(workspace)),
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
  );
}

export function createEditTransactionService(): EditTransactionService {
  const workspace = createWorkspaceBoundary();
  return new EditTransactionService(
    new StructuredDocumentLoader(workspace),
    new FileEditTransactionAdapter(workspace),
  );
}

export function createKicadIpcQueryService(): KicadIpcQueryService {
  return new KicadIpcQueryService(
    new KicadIpcQueryAdapter(
      new ProcessKicadIpcTransport(
        new SafeProcessRunner(),
        process.env['KICAD_IPC_HELPER'] ?? 'pcb-kicad-ipc-bridge',
      ),
    ),
  );
}

function createWorkspaceBoundary(): WorkspaceBoundary {
  return new WorkspaceBoundary(process.env['PCB_WORKSPACE'] ?? process.cwd(), {
    writeRoots: [
      process.env['PCB_OUTPUT_ROOT'] ?? 'artifacts',
      process.env['PCB_KNOWLEDGE_ROOT'] ?? '.pcb/knowledge',
      process.env['PCB_BUNDLE_ROOT'] ?? '.pcb/bundles',
      process.env['PCB_GOVERNANCE_ROOT'] ?? '.pcb/governance',
      process.env['PCB_SCHEMATIC_KB_ROOT'] ?? '.pcb/schematic-kb',
      process.env['PCB_EDIT_ROOT'] ?? 'designs',
      '.pcb/transactions',
    ],
  });
}
