import { z } from 'zod';
import { engineeringQuantityInputSchema } from '../requirements/requirements.js';

const id = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-zA-Z0-9._:-]+$/);
const length = engineeringQuantityInputSchema.refine(
  ({ dimension }) => dimension === 'length',
  'Expected length.',
);
export const libraryWaiverSchema = z.object({
  findingCode: id,
  objectId: id,
  reason: z.string().min(10),
  approvedBy: z.string().min(1),
  approvedAt: z.iso.datetime({ offset: true }),
});
export const libraryAssetManifestSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  id,
  symbolPath: z.string().min(1),
  footprintPath: z.string().min(1),
  modelPath: z.string().min(1),
  datasheet: z.string().url(),
  expectedPins: z
    .array(
      z.object({
        number: id,
        name: z.string().min(1),
        electricalType: z.enum([
          'input',
          'output',
          'bidirectional',
          'passive',
          'power_in',
          'power_out',
          'open_collector',
          'open_emitter',
          'no_connect',
        ]),
        unit: z.number().int().positive().default(1),
        hidden: z.boolean().default(false),
      }),
    )
    .min(1),
  expectedBody: z.object({ width: length, height: length, depth: length }),
  tolerance: length.default({ value: 0.25, unit: 'mm', dimension: 'length' }),
  expectedModelTransform: z
    .object({
      offset: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
      rotation: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
      scale: z.tuple([z.number(), z.number(), z.number()]).default([1, 1, 1]),
    })
    .default({ offset: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }),
  waivers: z.array(libraryWaiverSchema).default([]),
});
export const libraryFindingSchema = z.object({
  code: id,
  severity: z.enum(['info', 'warning', 'error']),
  asset: z.enum(['symbol', 'footprint', 'model', 'mapping']),
  message: z.string(),
  location: z.object({
    path: z.string(),
    objectType: z.string(),
    objectId: id,
    line: z.number().int().positive().optional(),
  }),
  remediation: z.string(),
  waived: z.boolean(),
  waiver: libraryWaiverSchema.optional(),
});
export const libraryValidationReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  manifestId: id,
  passed: z.boolean(),
  assets: z.object({ symbol: z.string(), footprint: z.string(), model: z.string() }),
  findings: z.array(libraryFindingSchema),
  alignment: z
    .object({
      footprintWidthMm: z.number(),
      footprintHeightMm: z.number(),
      modelWidthMm: z.number(),
      modelHeightMm: z.number(),
      deltaWidthMm: z.number(),
      deltaHeightMm: z.number(),
      withinTolerance: z.boolean(),
    })
    .optional(),
});
export type LibraryAssetManifest = z.infer<typeof libraryAssetManifestSchema>;
export type LibraryFinding = z.infer<typeof libraryFindingSchema>;
export type LibraryValidationReport = z.infer<typeof libraryValidationReportSchema>;
