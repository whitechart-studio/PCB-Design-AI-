import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type {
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
import { registerPcbTools } from './tools/register-pcb-tools.js';

export function createServer(
  service: PcbService,
  knowledgeService: KnowledgeService,
  requirementsPolicyService: RequirementsPolicyService,
  systemArchitectureService: SystemArchitectureService,
  libraryValidationService: LibraryValidationService,
  componentGovernanceService: ComponentGovernanceService,
  schematicService: SchematicService,
  engineeringErcService: EngineeringErcService,
  componentSelectionService: ComponentSelectionService,
  boardService: BoardService,
  routingRuleService: RoutingRuleService,
  manufacturingDrcService: ManufacturingDrcService,
  boardAnalysisService: BoardAnalysisService,
  manufacturingExportService: ManufacturingExportService,
  mechanicalReviewService: MechanicalReviewService,
): McpServer {
  const server = new McpServer({ name: 'pcb-design-mcp', version: '0.1.0' });
  registerPcbTools(
    server,
    service,
    knowledgeService,
    requirementsPolicyService,
    systemArchitectureService,
    libraryValidationService,
    componentGovernanceService,
    schematicService,
    engineeringErcService,
    componentSelectionService,
    boardService,
    routingRuleService,
    manufacturingDrcService,
    boardAnalysisService,
    manufacturingExportService,
    mechanicalReviewService,
  );
  return server;
}
