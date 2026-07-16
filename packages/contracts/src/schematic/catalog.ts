import { z } from 'zod';

const id = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9._:/-]+$/);
const fingerprint = z.string().regex(/^sha256:[a-f0-9]{64}$/);

const sourceLocationSchema = z.object({
  path: z.string().min(1),
  line: z.number().int().positive().optional(),
});

const pointSchema = z.object({ xMm: z.number(), yMm: z.number() });

export const symbolCatalogPinGeometrySchema = z.object({
  position: pointSchema,
  angleDeg: z.number(),
  lengthMm: z.number().nonnegative(),
  connectionPoint: pointSchema,
  graphicEnd: pointSchema,
});

export const symbolCatalogBoundsSchema = z.object({
  minXmm: z.number(),
  minYmm: z.number(),
  maxXmm: z.number(),
  maxYmm: z.number(),
  widthMm: z.number().nonnegative(),
  heightMm: z.number().nonnegative(),
});

export const symbolCatalogPinSchema = z.object({
  number: z.string().min(1),
  name: z.string(),
  electricalType: z.string().min(1),
  role: z.string().min(1).optional(),
  aliases: z.array(z.string().min(1)).optional(),
  unit: z.number().int().positive().default(1),
  hidden: z.boolean().default(false),
  geometry: symbolCatalogPinGeometrySchema.optional(),
  source: sourceLocationSchema,
});

export const componentIntelligenceClaimSchema = z.object({
  id,
  sourceIds: z.array(id).min(1),
  rationale: z.string().min(1),
});

export const supportCircuitRequirementSchema = componentIntelligenceClaimSchema.extend({
  kind: z.string().min(1),
  requiredPinRoles: z.array(z.string().min(1)).default([]),
  optionalPinRoles: z.array(z.string().min(1)).default([]),
  generatedComponentKinds: z.array(z.string().min(1)).default([]),
});

export const layoutCautionSchema = componentIntelligenceClaimSchema.extend({
  severity: z.enum(['info', 'warning', 'error']).default('warning'),
  objectRole: z.string().min(1),
  message: z.string().min(1),
});

export const symbolCatalogRecordSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  id,
  libraryId: z.string().min(1),
  name: z.string().min(1),
  sourcePath: z.string().min(1),
  sourceHash: fingerprint,
  aliases: z.array(z.string().min(1)).default([]),
  properties: z.record(z.string(), z.string()).default({}),
  sourceIds: z.array(id).optional(),
  maturity: z
    .enum(['symbol-only', 'pin-roles', 'support-circuits', 'equation-aware', 'layout-aware'])
    .optional(),
  ratings: z.record(z.string(), z.string()).optional(),
  bounds: symbolCatalogBoundsSchema.optional(),
  pins: z.array(symbolCatalogPinSchema),
  supportCircuits: z.array(supportCircuitRequirementSchema).optional(),
  layoutCautions: z.array(layoutCautionSchema).optional(),
});

export const footprintCatalogPadSchema = z.object({
  number: z.string().min(1),
  type: z.string().min(1),
  shape: z.string().min(1),
  layers: z.array(z.string().min(1)),
  size: z.object({ widthMm: z.number().nonnegative(), heightMm: z.number().nonnegative() }),
  drillMm: z.number().nonnegative().optional(),
  source: sourceLocationSchema,
});

export const footprintCatalogRecordSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  id,
  name: z.string().min(1),
  sourcePath: z.string().min(1),
  sourceHash: fingerprint,
  properties: z.record(z.string(), z.string()).default({}),
  pads: z.array(footprintCatalogPadSchema),
});

export const catalogQueryResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  query: z.string(),
  symbols: z.array(
    z.object({
      id,
      libraryId: z.string(),
      name: z.string(),
      sourcePath: z.string(),
      pinCount: z.number().int().nonnegative(),
      matchedFields: z.array(z.string()),
    }),
  ),
});

export const componentIntelligenceReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  symbolId: id,
  libraryId: z.string().min(1),
  maturity: z.enum([
    'symbol-only',
    'pin-roles',
    'support-circuits',
    'equation-aware',
    'layout-aware',
  ]),
  sourceIds: z.array(id),
  pins: z.array(
    z.object({
      number: z.string().min(1),
      name: z.string(),
      role: z.string().min(1).optional(),
      aliases: z.array(z.string().min(1)),
      electricalType: z.string().min(1),
      geometry: symbolCatalogPinGeometrySchema.optional(),
    }),
  ),
  supportCircuits: z.array(supportCircuitRequirementSchema),
  layoutCautions: z.array(layoutCautionSchema),
  findings: z.array(
    z.object({
      code: id,
      severity: z.enum(['info', 'warning', 'error']),
      message: z.string().min(1),
      remediation: z.string().min(1),
    }),
  ),
});

export const learnedReferenceSchematicPatternSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  id,
  sourcePath: z.string().min(1),
  sourceHash: fingerprint,
  title: z.string().min(1),
  counts: z.object({
    sheets: z.number().int().nonnegative(),
    symbols: z.number().int().nonnegative(),
    wires: z.number().int().nonnegative(),
    labels: z.number().int().nonnegative(),
    junctions: z.number().int().nonnegative(),
    nets: z.number().int().nonnegative(),
    unconnectedPins: z.number().int().nonnegative(),
  }),
  hierarchy: z.object({
    pageCount: z.number().int().nonnegative(),
    maxDepth: z.number().int().nonnegative(),
    crossSheetNetCount: z.number().int().nonnegative(),
    unresolvedLabelCount: z.number().int().nonnegative(),
  }),
  componentFamilies: z.array(
    z.object({
      libraryId: z.string().min(1),
      value: z.string(),
      references: z.array(z.string().min(1)),
      count: z.number().int().positive(),
    }),
  ),
  netDomains: z.array(
    z.object({
      name: z.string().min(1),
      domain: z.enum(['power', 'ground', 'signal', 'interface', 'clock', 'reset', 'analog']),
      aliases: z.array(z.string().min(1)),
      endpointCount: z.number().int().nonnegative(),
    }),
  ),
  findings: z.array(
    z.object({
      code: id,
      severity: z.enum(['info', 'warning', 'error']),
      message: z.string().min(1),
      remediation: z.string().min(1),
    }),
  ),
});

export const learnedReferencePatternQueryResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  query: z.string(),
  patterns: z.array(learnedReferenceSchematicPatternSchema),
});

export const schematicKnowledgeCatalogSchema = z.object({
  schemaVersion: z.literal('1.0'),
  symbols: z.array(symbolCatalogRecordSchema),
  footprints: z.array(footprintCatalogRecordSchema),
  referencePatterns: z.array(learnedReferenceSchematicPatternSchema).default([]),
});

export const schematicSymbolResolutionFindingSchema = z.object({
  code: id,
  severity: z.enum(['info', 'warning', 'error']),
  componentId: id.optional(),
  symbolAssetId: z.string().min(1).optional(),
  message: z.string().min(1),
  remediation: z.string().min(1),
});

export const schematicSymbolResolutionReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  valid: z.boolean(),
  catalogSymbolCount: z.number().int().nonnegative(),
  components: z.array(
    z.object({
      componentId: id,
      reference: z.string().min(1),
      requestedSymbolAssetId: z.string().min(1).optional(),
      status: z.enum([
        'resolved',
        'missing',
        'ambiguous',
        'geometry-incomplete',
        'catalog-empty',
        'unresolved',
      ]),
      resolvedSymbolId: id.optional(),
      libraryId: z.string().min(1).optional(),
      candidateSymbolIds: z.array(id).default([]),
      pinCount: z.number().int().nonnegative().optional(),
      geometryPinCount: z.number().int().nonnegative().optional(),
      bounds: symbolCatalogBoundsSchema.optional(),
    }),
  ),
  findings: z.array(schematicSymbolResolutionFindingSchema),
});

export type SymbolCatalogPinGeometry = z.infer<typeof symbolCatalogPinGeometrySchema>;
export type SymbolCatalogBounds = z.infer<typeof symbolCatalogBoundsSchema>;
export type SymbolCatalogPin = z.infer<typeof symbolCatalogPinSchema>;
export type ComponentIntelligenceClaim = z.infer<typeof componentIntelligenceClaimSchema>;
export type SupportCircuitRequirement = z.infer<typeof supportCircuitRequirementSchema>;
export type LayoutCaution = z.infer<typeof layoutCautionSchema>;
export type SymbolCatalogRecord = z.infer<typeof symbolCatalogRecordSchema>;
export type FootprintCatalogPad = z.infer<typeof footprintCatalogPadSchema>;
export type FootprintCatalogRecord = z.infer<typeof footprintCatalogRecordSchema>;
export type SchematicKnowledgeCatalog = z.infer<typeof schematicKnowledgeCatalogSchema>;
export type CatalogQueryResult = z.infer<typeof catalogQueryResultSchema>;
export type ComponentIntelligenceReport = z.infer<typeof componentIntelligenceReportSchema>;
export type SchematicSymbolResolutionFinding = z.infer<
  typeof schematicSymbolResolutionFindingSchema
>;
export type SchematicSymbolResolutionReport = z.infer<typeof schematicSymbolResolutionReportSchema>;
export type LearnedReferenceSchematicPattern = z.infer<
  typeof learnedReferenceSchematicPatternSchema
>;
export type LearnedReferencePatternQueryResult = z.infer<
  typeof learnedReferencePatternQueryResultSchema
>;
