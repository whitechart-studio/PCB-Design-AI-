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
  BundleService,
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
  BoardAnalysisService,
  SchematicDeveloperService,
  SchematicIntentService,
  SchematicKnowledgeService,
  SchematicSymbolResolutionService,
  SchematicPatternService,
  SchematicQaService,
  SchematicResolverService,
  ManufacturingExportService,
  ManufacturingJobsetService,
  MechanicalReviewService,
  OperationsService,
  PlacementService,
  ProjectSessionService,
  QualityGateService,
  RevisionDiffService,
  SchematicService,
  SchematicWriteService,
  SystemArchitectureService,
  EditTransactionService,
  KicadIpcQueryService,
  LifecycleReadinessService,
} from '@pcb/core';
import {
  FileBundleStore,
  FileKnowledgeStore,
  FileGovernanceStore,
  FileSchematicKnowledgeStore,
  FileEditTransactionAdapter,
  SafeProcessRunner,
  StructuredDocumentLoader,
  WorkspaceAssetReader,
  WorkspaceAssetWriter,
  WorkspaceBoundary,
  WorkspaceResourceReader,
} from '@pcb/infrastructure';

export function createPcbService(): PcbService {
  const workspace = createWorkspace();
  return new PcbService(new KicadCliAdapter(new SafeProcessRunner(), { workspace }));
}

export function createKnowledgeService(): KnowledgeService {
  const root = process.env['PCB_KNOWLEDGE_ROOT'] ?? '.pcb/knowledge';
  return new KnowledgeService(new FileKnowledgeStore(createWorkspace(), root));
}

export function createBundleService(): BundleService {
  const workspace = createWorkspace();
  return new BundleService(
    new StructuredDocumentLoader(workspace),
    new FileBundleStore(workspace, process.env['PCB_BUNDLE_ROOT'] ?? '.pcb/bundles'),
  );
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

export function createSchematicDeveloperService(): SchematicDeveloperService {
  return new SchematicDeveloperService();
}

export function createSchematicKnowledgeService(): SchematicKnowledgeService {
  const workspace = createWorkspace();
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
  const workspace = createWorkspace();
  return new SchematicSymbolResolutionService(
    new StructuredDocumentLoader(workspace),
    new FileSchematicKnowledgeStore(
      workspace,
      `${process.env['PCB_SCHEMATIC_KB_ROOT'] ?? '.pcb/schematic-kb'}/catalog.json`,
    ),
  );
}

export function createSchematicIntentService(): SchematicIntentService {
  return new SchematicIntentService(new StructuredDocumentLoader(createWorkspace()));
}

export function createSchematicResolverService(): SchematicResolverService {
  const workspace = createWorkspace();
  return new SchematicResolverService(
    new FileSchematicKnowledgeStore(
      workspace,
      `${process.env['PCB_SCHEMATIC_KB_ROOT'] ?? '.pcb/schematic-kb'}/catalog.json`,
    ),
  );
}

export function createSchematicPatternService(): SchematicPatternService {
  const workspace = createWorkspace();
  return new SchematicPatternService(
    new FileSchematicKnowledgeStore(
      workspace,
      `${process.env['PCB_SCHEMATIC_KB_ROOT'] ?? '.pcb/schematic-kb'}/catalog.json`,
    ),
  );
}

export function createSchematicQaService(): SchematicQaService {
  const workspace = createWorkspace();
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
  const workspace = createWorkspace();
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
  const workspace = createWorkspace();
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
    new StructuredDocumentLoader(createWorkspace()),
    new ProductionKicadIpcAdapter(
      new ProcessKicadIpcBridgeTransport(
        new SafeProcessRunner(),
        process.env['KICAD_IPC_HELPER'] ?? 'pcb-kicad-ipc-bridge',
      ),
    ),
  );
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

export function createManufacturingJobsetService(): ManufacturingJobsetService {
  const workspace = createWorkspace();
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
  const workspace = createWorkspace();
  return new QualityGateService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceAssetReader(workspace),
  );
}

export function createLifecycleReadinessService(): LifecycleReadinessService {
  const workspace = createWorkspace();
  return new LifecycleReadinessService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceAssetReader(workspace),
  );
}

export function createOperationsService(): OperationsService {
  const workspace = createWorkspace();
  return new OperationsService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceAssetReader(workspace),
  );
}

export function createSecurityHardeningService(): SecurityHardeningService {
  const workspace = createWorkspace();
  return new SecurityHardeningService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceAssetReader(workspace),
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

export function createPlacementService(): PlacementService {
  const workspace = createWorkspace();
  return new PlacementService(
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
    new StructuredDocumentLoader(workspace),
  );
}

export function createProjectSessionService(): ProjectSessionService {
  const workspace = createWorkspace();
  return new ProjectSessionService(
    new StructuredDocumentLoader(workspace),
    new WorkspaceResourceReader(workspace),
  );
}

export function createRevisionDiffService(): RevisionDiffService {
  const workspace = createWorkspace();
  return new RevisionDiffService(
    new KicadSchematicReader(new WorkspaceAssetReader(workspace)),
    new KicadBoardReader(new WorkspaceAssetReader(workspace)),
  );
}

export function createEditTransactionService(): EditTransactionService {
  const workspace = createWorkspace();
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

function createWorkspace(): WorkspaceBoundary {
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
