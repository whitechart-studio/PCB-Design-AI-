import { z } from 'zod';

const fingerprint = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const id = z
  .string()
  .min(1)
  .max(240)
  .regex(/^[a-zA-Z0-9._:/-]+$/);

export const kicadIpcInstanceSchema = z.object({
  id,
  endpoint: z.string().min(1),
  projectPath: z.string().min(1).optional(),
  version: z.string().min(1),
  capabilities: z.array(z.enum(['snapshot', 'apply-operations', 'validate', 'rollback'])).min(1),
  busy: z.boolean(),
  tokenFingerprint: fingerprint.optional(),
});

export const kicadIpcDiscoveryReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  requestedInstanceId: id.optional(),
  selectedInstanceId: id.optional(),
  instances: z.array(kicadIpcInstanceSchema),
  findings: z.array(
    z.object({
      code: z.string().min(1),
      severity: z.enum(['warning', 'error']),
      message: z.string().min(1),
      remediation: z.string().min(1),
    }),
  ),
  reportHash: fingerprint,
});

export const guardedEditOperationSchema = z.object({
  op: z.enum(['set-property', 'connect-net', 'place-symbol', 'annotate']),
  target: z.string().min(1),
  value: z.string().min(1),
});

export const guardedEditRequestSchema = z.object({
  schemaVersion: z.literal('1.0'),
  transactionId: id,
  target: z.object({
    kind: z.enum(['schematic', 'board']),
    path: z.string().min(1),
  }),
  ipc: z.object({
    instanceId: id.optional(),
    projectPath: z.string().min(1).optional(),
    timeoutMs: z.number().int().positive().max(120_000).default(10_000),
    token: z.string().min(1).optional(),
  }),
  operations: z.array(guardedEditOperationSchema).min(1).max(100),
  validation: z.object({
    required: z.literal(true),
    profilePath: z.string().min(1).optional(),
  }),
  approval: z
    .object({
      approved: z.boolean().default(false),
      actor: z.string().min(1).optional(),
      reason: z.string().min(1).optional(),
    })
    .default({ approved: false }),
  idempotencyKey: id,
  sourceRevision: z.string().min(1),
});

export const guardedEditPlanSchema = z.object({
  schemaVersion: z.literal('1.0'),
  transactionId: id,
  target: z.object({
    kind: z.enum(['schematic', 'board']),
    path: z.string().min(1),
  }),
  selectedInstanceId: id,
  approved: z.boolean(),
  operations: z.array(guardedEditOperationSchema),
  noMutationBeforeApproval: z.literal(true),
  crashRecovery: z.object({
    strategy: z.literal('rollback-from-snapshot'),
    snapshotRequired: z.literal(true),
  }),
  idempotencyKey: id,
  sourceRevision: z.string().min(1),
  planHash: fingerprint,
});

export const guardedEditResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  transactionId: id,
  phase: z.enum(['previewed', 'applied', 'rolled-back', 'replayed']),
  targetPath: z.string().min(1),
  selectedInstanceId: id,
  applied: z.boolean(),
  validationPassed: z.boolean(),
  rolledBack: z.boolean(),
  idempotencyKey: id,
  snapshotRef: z.string().min(1).optional(),
  audit: z.object({
    eventId: id,
    actor: z.string().min(1),
    correlationId: id,
    tokenRedacted: z.literal(true),
    toolVersion: z.string().min(1),
    eventHash: fingerprint,
  }),
  findings: z.array(
    z.object({
      code: z.string().min(1),
      severity: z.enum(['warning', 'error']),
      message: z.string().min(1),
      remediation: z.string().min(1),
    }),
  ),
  resultHash: fingerprint,
});

export type KicadIpcInstance = z.infer<typeof kicadIpcInstanceSchema>;
export type KicadIpcDiscoveryReport = z.infer<typeof kicadIpcDiscoveryReportSchema>;
export type GuardedEditOperation = z.infer<typeof guardedEditOperationSchema>;
export type GuardedEditRequest = z.infer<typeof guardedEditRequestSchema>;
export type GuardedEditPlan = z.infer<typeof guardedEditPlanSchema>;
export type GuardedEditResult = z.infer<typeof guardedEditResultSchema>;
