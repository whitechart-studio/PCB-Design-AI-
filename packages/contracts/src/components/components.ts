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
export type ApprovedPart = z.infer<typeof approvedPartSchema>;
export type PromotionRequest = z.infer<typeof promotionRequestSchema>;
export type PromotionEvent = z.infer<typeof promotionEventSchema>;
export type GovernanceRegistry = z.infer<typeof governanceRegistrySchema>;
