import { z } from 'zod';

const identifierSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9._:-]+$/);
const timestampSchema = z.iso.datetime({ offset: true });

export const sourceKindSchema = z.enum([
  'datasheet',
  'application-note',
  'standard',
  'approved-circuit',
  'manufacturer-rule',
  'internal-lesson',
]);
export const sourceLifecycleSchema = z.enum(['draft', 'approved', 'deprecated', 'revoked']);
export const sourceAccessSchema = z.enum(['public', 'licensed', 'internal', 'restricted']);

export const ingestKnowledgeSourceInputSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  path: z.string().min(1),
  kind: sourceKindSchema,
  title: z.string().min(1).max(300),
  version: z.string().min(1).max(100),
  license: z.string().min(1).max(200),
  access: sourceAccessSchema,
  lifecycle: sourceLifecycleSchema.default('draft'),
});

export const knowledgeSourceSchema = z.object({
  schemaVersion: z.literal('1.0'),
  id: identifierSchema,
  kind: sourceKindSchema,
  title: z.string(),
  version: z.string(),
  checksum: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  byteLength: z.number().int().nonnegative(),
  mediaType: z.string(),
  originalFilename: z.string(),
  license: z.string(),
  access: sourceAccessSchema,
  lifecycle: sourceLifecycleSchema,
  contentPath: z.string(),
  ingestedAt: timestampSchema,
});

export const evidenceReferenceSchema = z.object({
  sourceId: identifierSchema,
  locator: z.string().min(1).max(500),
  excerpt: z.string().max(1000).optional(),
});

export const engineeringClaimSchema = z
  .object({
    id: identifierSchema,
    statement: z.string().min(1).max(4000),
    evidence: z.array(evidenceReferenceSchema),
    assumptions: z.array(z.string().min(1).max(1000)).default([]),
    confidence: z.number().min(0).max(1),
    affectedObjects: z.array(identifierSchema).default([]),
    support: z.enum(['supported', 'unsupported']),
  })
  .superRefine((claim, context) => {
    if (claim.support === 'supported' && claim.evidence.length === 0)
      context.addIssue({
        code: 'custom',
        path: ['evidence'],
        message: 'Supported claims require evidence.',
      });
  });

export const recordDecisionInputSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  title: z.string().min(1).max(300),
  recommendation: z.string().min(1).max(4000),
  rationale: z.string().min(1).max(4000),
  claims: z.array(engineeringClaimSchema).min(1),
  author: z.string().min(1).max(200),
  affectedObjects: z.array(identifierSchema).default([]),
  recordedAt: timestampSchema.optional(),
});

export const engineeringDecisionSchema = recordDecisionInputSchema.extend({
  schemaVersion: z.literal('1.0'),
  id: identifierSchema,
  recordedAt: timestampSchema,
});

export const knowledgeCatalogSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sources: z.array(knowledgeSourceSchema),
  decisions: z.array(engineeringDecisionSchema),
});

export type IngestKnowledgeSourceInput = z.input<typeof ingestKnowledgeSourceInputSchema>;
export type KnowledgeSource = z.infer<typeof knowledgeSourceSchema>;
export type RecordDecisionInput = z.input<typeof recordDecisionInputSchema>;
export type EngineeringDecision = z.infer<typeof engineeringDecisionSchema>;
export type KnowledgeCatalog = z.infer<typeof knowledgeCatalogSchema>;
