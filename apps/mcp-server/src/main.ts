#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { errorMessage } from '@pcb/core';
import {
  createBundleService,
  createComponentGovernanceService,
  createComponentSelectionService,
  createBoardService,
  createEngineeringErcService,
  createGeneratedSchematicValidationService,
  createGuardedEditService,
  createKnowledgeService,
  createLibraryValidationService,
  createPcbService,
  createRequirementsPolicyService,
  createRoutingRuleService,
  createSecurityHardeningService,
  createManufacturingDrcService,
  createBoardAnalysisService,
  createSchematicDeveloperService,
  createSchematicIntentService,
  createSchematicKnowledgeService,
  createSchematicSymbolResolutionService,
  createSchematicPatternService,
  createSchematicQaService,
  createSchematicResolverService,
  createManufacturingExportService,
  createManufacturingJobsetService,
  createMechanicalReviewService,
  createOperationsService,
  createPlacementService,
  createProjectSessionService,
  createQualityGateService,
  createRevisionDiffService,
  createSchematicService,
  createSchematicWriteService,
  createSystemArchitectureService,
  createEditTransactionService,
  createKicadIpcQueryService,
  createLifecycleReadinessService,
} from './composition/create-service.js';
import { createServer } from './server.js';

const server = createServer(
  createPcbService(),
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
process.on('SIGINT', () => {
  void server.close().finally(() => process.exit(0));
});

server.connect(new StdioServerTransport()).catch((error: unknown) => {
  process.stderr.write(`PCB MCP failed: ${errorMessage(error)}\n`);
  process.exitCode = 1;
});
