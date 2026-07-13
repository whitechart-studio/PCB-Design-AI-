import { z } from 'zod';

const id = z
  .string()
  .min(1)
  .max(240)
  .regex(/^[a-zA-Z0-9._:/-]+$/);
const fingerprint = z.string().regex(/^sha256:[a-f0-9]{64}$/);

export const revisionDiffChangeSchema = z.object({
  id,
  domain: z.enum([
    'schematic-component',
    'schematic-net',
    'board-footprint',
    'board-net',
    'board-routing',
    'board-zone',
    'board-geometry',
    'board-rule',
  ]),
  status: z.enum(['added', 'removed', 'changed']),
  severity: z.enum(['info', 'warning', 'error']),
  matchKey: z.string().min(1),
  beforeHash: fingerprint.optional(),
  afterHash: fingerprint.optional(),
  summary: z.string().min(1),
  evidence: z.array(z.string().min(1)).default([]),
});

export const revisionDiffAuditEventSchema = z.object({
  schemaVersion: z.literal('1.0'),
  eventId: id,
  operation: z.literal('revision-diff'),
  actor: z.string().min(1),
  idempotencyKey: id,
  correlationId: id,
  redactedRequest: z.record(z.string(), z.unknown()),
  sourceFingerprints: z.object({ before: fingerprint, after: fingerprint }),
  toolVersion: z.string().min(1),
  eventHash: fingerprint,
});

export const revisionDiffReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  kind: z.enum(['schematic', 'board']),
  beforePath: z.string().min(1),
  afterPath: z.string().min(1),
  beforeFingerprint: fingerprint,
  afterFingerprint: fingerprint,
  summary: z.object({
    added: z.number().int().nonnegative(),
    removed: z.number().int().nonnegative(),
    changed: z.number().int().nonnegative(),
    breaking: z.number().int().nonnegative(),
  }),
  changes: z.array(revisionDiffChangeSchema),
  jsonSummaryHash: fingerprint,
  visualSummaryHash: fingerprint,
  summariesAgree: z.boolean(),
  audit: revisionDiffAuditEventSchema,
});

export type RevisionDiffChange = z.infer<typeof revisionDiffChangeSchema>;
export type RevisionDiffAuditEvent = z.infer<typeof revisionDiffAuditEventSchema>;
export type RevisionDiffReport = z.infer<typeof revisionDiffReportSchema>;
