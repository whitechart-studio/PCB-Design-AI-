#!/usr/bin/env node
import { toErrorEnvelope } from '@pcb/core';
import { createProgram } from './commands/create-program.js';
import {
  createComponentGovernanceService,
  createComponentSelectionService,
  createBoardService,
  createEngineeringErcService,
  createKnowledgeService,
  createLibraryValidationService,
  createPcbService,
  createRequirementsPolicyService,
  createRoutingRuleService,
  createManufacturingDrcService,
  createSchematicIntentService,
  createSchematicKnowledgeService,
  createSchematicPatternService,
  createSchematicResolverService,
  createSchematicWriteService,
  createBoardAnalysisService,
  createManufacturingExportService,
  createMechanicalReviewService,
  createSchematicService,
  createSystemArchitectureService,
  createWorkspaceService,
} from './composition/create-service.js';

const program = createProgram(
  createPcbService(),
  createWorkspaceService(),
  createKnowledgeService(),
  createRequirementsPolicyService(),
  createSystemArchitectureService(),
  createLibraryValidationService(),
  createComponentGovernanceService(),
  createSchematicKnowledgeService(),
  createSchematicIntentService(),
  createSchematicResolverService(),
  createSchematicPatternService(),
  createSchematicWriteService(),
  createSchematicService(),
  createEngineeringErcService(),
  createComponentSelectionService(),
  createBoardService(),
  createRoutingRuleService(),
  createManufacturingDrcService(),
  createBoardAnalysisService(),
  createManufacturingExportService(),
  createMechanicalReviewService(),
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
