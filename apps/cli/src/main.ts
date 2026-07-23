#!/usr/bin/env node
import { toErrorEnvelope } from '@pcb/core';
import { createProgram } from './commands/create-program.js';
import {
  createComponentGovernanceService,
  createComponentSelectionService,
  createBoardService,
  createEngineeringErcService,
  createGeneratedSchematicValidationService,
  createGuardedEditService,
  createBundleService,
  createKnowledgeService,
  createLibraryValidationService,
  createPcbService,
  createRequirementsPolicyService,
  createRoutingRuleService,
  createSecurityHardeningService,
  createManufacturingDrcService,
  createSchematicIntentService,
  createSchematicDeveloperService,
  createSchematicKnowledgeService,
  createSchematicSymbolResolutionService,
  createSchematicPatternService,
  createSchematicQaService,
  createSchematicResolverService,
  createSchematicWriteService,
  createBoardAnalysisService,
  createManufacturingExportService,
  createManufacturingJobsetService,
  createMechanicalReviewService,
  createOperationsService,
  createPlacementService,
  createProjectSessionService,
  createQualityGateService,
  createRevisionDiffService,
  createSchematicService,
  createSystemArchitectureService,
  createWorkspaceService,
  createEditTransactionService,
  createKicadIpcQueryService,
  createLifecycleReadinessService,
} from './composition/create-service.js';

const program = createProgram(
  createPcbService(),
  createWorkspaceService(),
  createKnowledgeService(),
  createBundleService(),
  createRequirementsPolicyService(),
  createSystemArchitectureService(),
  createLibraryValidationService(),
  createComponentGovernanceService(),
  createSchematicDeveloperService(),
  createSchematicKnowledgeService(),
  createSchematicSymbolResolutionService(),
  createSchematicIntentService(),
  createSchematicResolverService(),
  createSchematicPatternService(),
  createSchematicQaService(),
  createSchematicWriteService(),
  createGeneratedSchematicValidationService(),
  createGuardedEditService(),
  createSchematicService(),
  createEngineeringErcService(),
  createComponentSelectionService(),
  createBoardService(),
  createRoutingRuleService(),
  createSecurityHardeningService(),
  createManufacturingDrcService(),
  createBoardAnalysisService(),
  createManufacturingExportService(),
  createManufacturingJobsetService(),
  createMechanicalReviewService(),
  createOperationsService(),
  createPlacementService(),
  createProjectSessionService(),
  createQualityGateService(),
  createRevisionDiffService(),
  createEditTransactionService(),
  createKicadIpcQueryService(),
  createLifecycleReadinessService(),
);

program.parseAsync().catch((error: unknown) => {
  process.stderr.write(`${JSON.stringify(toErrorEnvelope(error))}\n`);
  process.exitCode = exitCode(error);
});

function exitCode(error: unknown): number {
  if (!(error instanceof Error) || !('code' in error)) return 70;
  switch (error.code) {
    case 'INVALID_REQUEST':
      return 2;
    case 'WORKSPACE_VIOLATION':
      return 3;
    case 'CAPABILITY_UNAVAILABLE':
      return 4;
    case 'ENGINEERING_VALIDATION_FAILED':
      return 5;
    case 'EXTERNAL_TOOL_FAILED':
      return 6;
    case 'OPERATION_TIMEOUT':
    case 'OPERATION_CANCELLED':
      return 7;
    case 'OUTPUT_LIMIT_EXCEEDED':
      return 6;
    default:
      return 70;
  }
}
