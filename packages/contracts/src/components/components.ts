import { z } from 'zod';
import { normalizedEngineeringQuantitySchema } from '../requirements/requirements.js';
const id = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-zA-Z0-9._:-]+$/);
const fingerprint = z.string().regex(/^sha256:[a-f0-9]{64}$/);
export const assetReferenceSchema = z.object({
  assetId: id,
  revision: z.string().min(1),
  fingerprint,
  validationManifestId: id,
});
export const approvedPartSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  id,
  internalPartNumber: id,
  manufacturer: z.object({ name: z.string().min(1), partNumber: z.string().min(1) }),
  datasheetSourceId: id,
  lifecycle: z.enum(['active', 'not-recommended', 'last-time-buy', 'obsolete']),
  ratings: z.record(z.string(), normalizedEngineeringQuantitySchema),
  derating: z.array(
    z.object({
      rating: z.string(),
      maximumOperatingFraction: z.number().positive().max(1),
      rationale: z.string().min(1),
    }),
  ),
  sourcing: z.array(
    z.object({
      supplier: z.string(),
      supplierPartNumber: z.string(),
      region: z.string(),
      evidenceSourceId: id,
    }),
  ),
  assets: z.object({
    symbol: assetReferenceSchema,
    footprint: assetReferenceSchema,
    model: assetReferenceSchema,
  }),
  alternates: z
    .array(
      z
        .object({
          componentId: id,
          compatibility: z.object({
            pinout: z.boolean(),
            footprint: z.boolean(),
            electrical: z.boolean(),
            firmware: z.boolean(),
          }),
          constraints: z.array(z.string().min(1)).default([]),
        })
        .superRefine((alternate, context) => {
          if (
            Object.values(alternate.compatibility).some((compatible) => !compatible) &&
            alternate.constraints.length === 0
          )
            context.addIssue({
              code: 'custom',
              path: ['constraints'],
              message:
                'Alternates with compatibility limits must document the exact engineering constraints.',
            });
        }),
    )
    .default([]),
});
export const promotionStateSchema = z.enum([
  'vendor',
  'staging',
  'reviewed',
  'production-approved',
  'deprecated',
]);
export const promotionRequestSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  assetId: id,
  revision: z.string(),
  fingerprint,
  from: promotionStateSchema,
  to: promotionStateSchema,
  reviewer: z.string().min(1),
  reason: z.string().min(10),
  evidenceIds: z.array(id).min(1),
  reviewedAt: z.iso.datetime({ offset: true }),
});
export const promotionEventSchema = promotionRequestSchema.extend({
  eventId: id,
  previousEventHash: fingerprint.nullable(),
  eventHash: fingerprint,
});
export const governanceRegistrySchema = z.object({
  schemaVersion: z.literal('1.0'),
  events: z.array(promotionEventSchema),
});
export const productionEligibilitySchema = z.object({
  schemaVersion: z.literal('1.0'),
  componentId: id,
  eligible: z.boolean(),
  blockers: z.array(
    z.object({ code: id, assetId: id, message: z.string(), remediation: z.string() }),
  ),
});

const selectionConstraintSchema = z
  .object({
    id,
    field: z
      .string()
      .regex(
        /^(rating\.[a-zA-Z0-9_.-]+|package\.(widthMm|heightMm|maxPowerW)|lifecycle\.(years|state)|supply\.(stock|unitCost|leadTimeDays)|manufacturer\.name)$/,
      ),
    operator: z.enum(['minimum', 'maximum', 'equal', 'one-of']),
    value: z.union([z.number().finite(), z.string(), z.array(z.string()).min(1)]),
    hard: z.boolean().default(true),
    weight: z.number().positive().default(1),
    rationale: z.string().min(1),
  })
  .superRefine((constraint, context) => {
    if (
      (constraint.operator === 'minimum' || constraint.operator === 'maximum') &&
      typeof constraint.value !== 'number'
    )
      context.addIssue({
        code: 'custom',
        path: ['value'],
        message: 'Numeric bounds require a number.',
      });
    if (constraint.operator === 'one-of' && !Array.isArray(constraint.value))
      context.addIssue({
        code: 'custom',
        path: ['value'],
        message: 'one-of requires a string list.',
      });
    if (constraint.operator === 'equal' && Array.isArray(constraint.value))
      context.addIssue({
        code: 'custom',
        path: ['value'],
        message: 'equal requires a scalar value.',
      });
  });
const supplyEvidenceSchema = z.object({
  sourceId: id,
  observedAt: z.iso.datetime({ offset: true }),
  supplier: z.string().min(1),
  stock: z.number().int().nonnegative(),
  unitCost: z.number().nonnegative(),
  currency: z.string().length(3),
  minimumOrderQuantity: z.number().int().positive().default(1),
  leadTimeDays: z.number().nonnegative(),
});
export const componentSelectionRequestSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  id,
  targetQuantity: z.number().int().positive(),
  currency: z.string().length(3),
  maximumEvidenceAgeDays: z.number().positive().default(30),
  candidates: z
    .array(
      z.object({
        componentPath: z.string().min(1),
        lifecycleYears: z.number().nonnegative(),
        package: z.object({
          name: z.string().min(1),
          widthMm: z.number().positive(),
          heightMm: z.number().positive(),
          maxPowerW: z.number().positive(),
        }),
        supplyEvidence: z.array(supplyEvidenceSchema).min(1),
      }),
    )
    .min(1)
    .max(100),
  constraints: z.array(selectionConstraintSchema).min(1),
});
export const componentSelectionResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  requestId: id,
  evaluatedAt: z.iso.datetime({ offset: true }),
  ranking: z.array(
    z.object({
      rank: z.number().int().positive(),
      componentId: id,
      internalPartNumber: id,
      eligible: z.boolean(),
      score: z.number().min(0).max(100),
      scoreBreakdown: z.array(
        z.object({
          constraintId: id,
          passed: z.boolean(),
          hard: z.boolean(),
          weight: z.number(),
          contribution: z.number(),
          actual: z.union([z.number(), z.string(), z.array(z.string())]).nullable(),
          expected: z.union([z.number(), z.string(), z.array(z.string())]),
          explanation: z.string(),
        }),
      ),
      findings: z.array(
        z.object({
          code: id,
          severity: z.enum(['info', 'warning', 'error']),
          message: z.string(),
          evidenceIds: z.array(id),
          remediation: z.string(),
        }),
      ),
      evidenceAgeDays: z.number().nonnegative(),
      totalCost: z.number().nonnegative(),
      currency: z.string().length(3),
    }),
  ),
});
export type ApprovedPart = z.infer<typeof approvedPartSchema>;
export type PromotionRequest = z.infer<typeof promotionRequestSchema>;
export type PromotionEvent = z.infer<typeof promotionEventSchema>;
export type GovernanceRegistry = z.infer<typeof governanceRegistrySchema>;
export type ComponentSelectionRequest = z.infer<typeof componentSelectionRequestSchema>;
export type ComponentSelectionResult = z.infer<typeof componentSelectionResultSchema>;
