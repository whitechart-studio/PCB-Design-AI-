import { z } from 'zod';
import { schematicIntentFindingSchema, schematicProductionQualitySchema } from './intent.js';

const id = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9._:/-]+$/);

const fingerprint = z.string().regex(/^sha256:[a-f0-9]{64}$/);

export const generatedSchematicArtifactSchema = z.object({
  kind: z.enum(['manifest', 'svg', 'json', 'bom-json', 'kicad-pdf', 'kicad-svg']),
  path: z.string().min(1),
  fingerprint,
});

export const generatedSchematicBomRowSchema = z.object({
  references: z.array(z.string().min(1)).min(1),
  componentIds: z.array(id).min(1),
  quantity: z.number().int().positive(),
  value: z.string(),
  symbolAssetId: z.string().min(1).optional(),
  footprintAssetId: z.string().min(1).optional(),
  manufacturerPartNumber: z.string().min(1).optional(),
  dnp: z.boolean(),
  excludedFromBom: z.boolean(),
});

export const generatedSchematicPcbReadinessSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  passed: z.boolean(),
  findingCount: z.number().int().nonnegative(),
  findings: z.array(schematicIntentFindingSchema),
  bom: z.object({
    rowCount: z.number().int().nonnegative(),
    productionQuantity: z.number().int().nonnegative(),
    dnpQuantity: z.number().int().nonnegative(),
    excludedQuantity: z.number().int().nonnegative(),
    rows: z.array(generatedSchematicBomRowSchema),
  }),
  footprintCoverage: z.object({
    productionComponentCount: z.number().int().nonnegative(),
    assignedCount: z.number().int().nonnegative(),
    missingCount: z.number().int().nonnegative(),
    placeholderCount: z.number().int().nonnegative(),
  }),
  netlistSummary: z.object({
    netCount: z.number().int().nonnegative(),
    endpointCount: z.number().int().nonnegative(),
    unconnectedPinCount: z.number().int().nonnegative(),
    diagnosticCount: z.number().int().nonnegative(),
  }),
});

export const generatedSchematicVisualQaSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  passed: z.boolean(),
  findingCount: z.number().int().nonnegative(),
  findings: z.array(schematicIntentFindingSchema),
  blank: z.boolean(),
  objectCounts: z.object({
    sheets: z.number().int().nonnegative(),
    symbols: z.number().int().nonnegative(),
    wires: z.number().int().nonnegative(),
    labels: z.number().int().nonnegative(),
    junctions: z.number().int().nonnegative(),
  }),
  sheetBounds: z.object({
    minXmm: z.number(),
    minYmm: z.number(),
    maxXmm: z.number(),
    maxYmm: z.number(),
    widthMm: z.number().nonnegative(),
    heightMm: z.number().nonnegative(),
  }),
  overlapCount: z.number().int().nonnegative(),
  unreadableTextCount: z.number().int().nonnegative(),
  floatingSymbolCount: z.number().int().nonnegative(),
});

export const generatedSchematicValidationManifestSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  valid: z.boolean(),
  intentFingerprint: fingerprint,
  schematicPath: z.string().min(1),
  schematicFingerprint: fingerprint,
  kicadVersion: z.string().min(1),
  validatedAt: z.string().datetime(),
  checks: z.object({
    intent: z.object({ passed: z.boolean(), findingCount: z.number().int().nonnegative() }),
    netlist: z.object({ passed: z.boolean(), findingCount: z.number().int().nonnegative() }),
    erc: z.object({
      status: z.enum(['not-run', 'passed', 'failed']),
      findingCount: z.number().int().nonnegative(),
    }),
    pcbReadiness: z.object({ passed: z.boolean(), findingCount: z.number().int().nonnegative() }),
    visualQa: z.object({ passed: z.boolean(), findingCount: z.number().int().nonnegative() }),
    productionQuality: z.object({
      passed: z.boolean(),
      overallScore: z.number().int().min(0).max(100),
      threshold: z.number().int().min(0).max(100),
    }),
    artifacts: z.object({ passed: z.boolean(), paths: z.array(z.string()) }),
  }),
  pcbReadiness: generatedSchematicPcbReadinessSchema,
  visualQa: generatedSchematicVisualQaSchema,
  productionQuality: schematicProductionQualitySchema,
  findings: z.array(schematicIntentFindingSchema),
  artifacts: z.array(generatedSchematicArtifactSchema),
});

export type GeneratedSchematicArtifact = z.infer<typeof generatedSchematicArtifactSchema>;
export type GeneratedSchematicBomRow = z.infer<typeof generatedSchematicBomRowSchema>;
export type GeneratedSchematicPcbReadiness = z.infer<typeof generatedSchematicPcbReadinessSchema>;
export type GeneratedSchematicVisualQa = z.infer<typeof generatedSchematicVisualQaSchema>;
export type GeneratedSchematicValidationManifest = z.infer<
  typeof generatedSchematicValidationManifestSchema
>;
