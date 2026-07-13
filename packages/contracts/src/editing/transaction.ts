import { z } from 'zod';

const sha256 = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const id = z.string().regex(/^[a-z0-9][a-z0-9:_-]{0,127}$/);

export const editTransactionSpecificationSchema = z.object({
  schemaVersion: z.literal('1.0'),
  transactionId: id,
  idempotencyKey: id,
  actor: z.string().min(1).max(200),
  sourceRevision: z.string().min(1),
  toolVersion: z.string().min(1),
  operation: z.object({
    kind: z.literal('replace-file'),
    targetPath: z.string().min(1),
    sourcePath: z.string().min(1),
    expectedTargetHash: sha256,
    validation: z.enum(['content-hash', 'json-document']),
  }),
});

export const editTransactionPlanSchema = z.object({
  schemaVersion: z.literal('1.0'),
  transactionId: id,
  idempotencyKey: id,
  actor: z.string(),
  sourceRevision: z.string(),
  toolVersion: z.string(),
  operation: z.literal('replace-file'),
  targetPath: z.string(),
  sourcePath: z.string(),
  beforeHash: sha256,
  proposedHash: sha256,
  beforeBytes: z.number().int().nonnegative(),
  proposedBytes: z.number().int().nonnegative(),
  validation: z.enum(['content-hash', 'json-document']),
  approvalRequired: z.literal(true),
  planHash: sha256,
});

export const editTransactionResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  transactionId: id,
  idempotencyKey: id,
  status: z.enum(['committed', 'rolled-back', 'recovered']),
  planHash: sha256,
  beforeHash: sha256,
  afterHash: sha256,
  validation: z.object({ passed: z.boolean(), validator: z.string(), message: z.string() }),
  idempotentReplay: z.boolean(),
  recoveryJournal: z.string(),
  audit: z.object({
    eventId: z.string(),
    actor: z.string(),
    approvedBy: z.string(),
    sourceRevision: z.string(),
    toolVersion: z.string(),
    eventHash: sha256,
  }),
});

export const editRecoveryResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  transactionId: id,
  action: z.enum(['none', 'restored', 'committed']),
  journalState: z.enum(['absent', 'prepared', 'applied', 'committed', 'rolled-back']),
});

export const editTransactionJournalSchema = z.object({
  schemaVersion: z.literal('1.0'),
  transactionId: id,
  state: z.enum(['prepared', 'applied', 'committed', 'rolled-back']),
  plan: editTransactionPlanSchema,
  afterHash: sha256,
  validation: z.object({ passed: z.boolean(), validator: z.string(), message: z.string() }),
});

export type EditTransactionSpecification = z.infer<typeof editTransactionSpecificationSchema>;
export type EditTransactionPlan = z.infer<typeof editTransactionPlanSchema>;
export type EditTransactionResult = z.infer<typeof editTransactionResultSchema>;
export type EditRecoveryResult = z.infer<typeof editRecoveryResultSchema>;
export type EditTransactionJournal = z.infer<typeof editTransactionJournalSchema>;
