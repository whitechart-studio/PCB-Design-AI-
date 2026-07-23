import { z } from 'zod';

const id = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9._:/-]+$/);

const sha256 = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const qaStatus = z.enum(['passed', 'needs-review', 'blocked']);

const endpoint = z.object({
  componentId: id,
  reference: z.string().min(1),
  pinNumber: z.string().min(1),
  pinName: z.string().min(1),
});

export const schematicQaFindingSchema = z.object({
  code: id,
  severity: z.enum(['info', 'warning', 'error']),
  category: z.enum([
    'intent',
    'pin-role',
    'connectivity',
    'support-circuit',
    'electrical-type',
    'bundle-rule',
  ]),
  confidence: z.number().min(0).max(1),
  objectIds: z.array(id).default([]),
  sourceIds: z.array(id).default([]),
  message: z.string().min(1),
  remediation: z.string().min(1),
});

export const schematicQaPinConnectionSchema = endpoint.extend({
  componentId: id,
  role: z.string().min(1).optional(),
  netId: id.optional(),
  netName: z.string().min(1).optional(),
  confidence: z.number().min(0).max(1),
});

export const schematicQaProposalOperationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('connect-pin'),
    componentId: id,
    reference: z.string().min(1),
    pinNumber: z.string().min(1),
    pinName: z.string().min(1),
    netId: id,
    netName: z.string().min(1),
  }),
  z.object({
    kind: z.literal('add-support-component'),
    role: z.string().min(1),
    componentKind: z.string().min(1),
    value: z.string().min(1).optional(),
    connectBetweenNetIds: z.array(id).min(2).max(2).optional(),
  }),
]);

export const schematicQaProposalSchema = z.object({
  id,
  findingCode: id,
  confidence: z.number().min(0).max(1),
  summary: z.string().min(1),
  rationale: z.string().min(1),
  operations: z.array(schematicQaProposalOperationSchema).min(1),
  requiresApproval: z.literal(true).default(true),
});

export const schematicQaAnalysisReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  status: qaStatus,
  bundle: z
    .object({
      id,
      version: z.string().min(1),
    })
    .optional(),
  patternId: id.optional(),
  checks: z.object({
    intentValid: z.boolean(),
    bundlePatternLoaded: z.boolean(),
    requiredSymbolRoles: z.number().int().nonnegative(),
    requiredPinRoles: z.number().int().nonnegative(),
    analyzedPinConnections: z.number().int().nonnegative(),
    proposalCount: z.number().int().nonnegative(),
  }),
  pinConnections: z.array(schematicQaPinConnectionSchema),
  findings: z.array(schematicQaFindingSchema),
});

export const schematicQaProposalReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  status: z.enum(['no-change', 'proposals-ready', 'blocked']),
  findings: z.array(schematicQaFindingSchema),
  proposals: z.array(schematicQaProposalSchema),
});

export const schematicQaRepairSummarySchema = z.object({
  beforeStatus: qaStatus,
  afterStatus: qaStatus,
  beforeErrors: z.number().int().nonnegative(),
  afterErrors: z.number().int().nonnegative(),
  beforeWarnings: z.number().int().nonnegative(),
  afterWarnings: z.number().int().nonnegative(),
  resolvedFindingCodes: z.array(id),
});

export const schematicQaRepairPlanSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  status: z.enum(['ready', 'blocked']),
  bundle: z
    .object({
      id,
      version: z.string().min(1),
    })
    .optional(),
  patternId: id.optional(),
  outputPath: z.string().min(1),
  selectedProposalIds: z.array(id).min(1),
  operations: z.array(schematicQaProposalOperationSchema).min(1),
  inputHash: sha256,
  proposedHash: sha256,
  planHash: sha256,
  approvalRequired: z.literal(true),
  qa: schematicQaRepairSummarySchema,
  blockers: z.array(schematicQaFindingSchema),
});

export const schematicQaRepairResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  status: z.literal('written'),
  bundle: z
    .object({
      id,
      version: z.string().min(1),
    })
    .optional(),
  patternId: id.optional(),
  outputPath: z.string().min(1),
  selectedProposalIds: z.array(id).min(1),
  inputHash: sha256,
  outputHash: sha256,
  planHash: sha256,
  approvedBy: z.string().min(1),
  auditHash: sha256,
  qa: schematicQaRepairSummarySchema,
});

export type SchematicQaFinding = z.infer<typeof schematicQaFindingSchema>;
export type SchematicQaPinConnection = z.infer<typeof schematicQaPinConnectionSchema>;
export type SchematicQaProposalOperation = z.infer<typeof schematicQaProposalOperationSchema>;
export type SchematicQaProposal = z.infer<typeof schematicQaProposalSchema>;
export type SchematicQaAnalysisReport = z.infer<typeof schematicQaAnalysisReportSchema>;
export type SchematicQaProposalReport = z.infer<typeof schematicQaProposalReportSchema>;
export type SchematicQaRepairSummary = z.infer<typeof schematicQaRepairSummarySchema>;
export type SchematicQaRepairPlan = z.infer<typeof schematicQaRepairPlanSchema>;
export type SchematicQaRepairResult = z.infer<typeof schematicQaRepairResultSchema>;
