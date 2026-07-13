#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { errorMessage } from '@pcb/core';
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
  createBoardAnalysisService,
  createManufacturingExportService,
  createMechanicalReviewService,
  createSchematicService,
  createSystemArchitectureService,
} from './composition/create-service.js';
import { createServer } from './server.js';

const server = createServer(
  createPcbService(),
  createKnowledgeService(),
  createRequirementsPolicyService(),
  createSystemArchitectureService(),
  createLibraryValidationService(),
  createComponentGovernanceService(),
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
process.on('SIGINT', () => {
  void server.close().finally(() => process.exit(0));
});

server.connect(new StdioServerTransport()).catch((error: unknown) => {
  process.stderr.write(`PCB MCP failed: ${errorMessage(error)}\n`);
  process.exitCode = 1;
});
