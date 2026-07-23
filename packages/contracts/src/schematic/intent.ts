import { z } from 'zod';
import { assetReferenceSchema } from '../components/components.js';

const id = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9._:/-]+$/);

const traceSchema = z.object({
  requirementIds: z.array(id).default([]),
  evidenceIds: z.array(id).default([]),
  rationale: z.string().min(1).optional(),
});

const schematicIntentAssetReferenceSchema = assetReferenceSchema.partial();

const schematicDrawingSheetSchema = z.object({
  paper: z.string().min(1).default('A4'),
  title: z.string().min(1).optional(),
  revision: z.string().min(1).optional(),
  date: z.string().min(1).optional(),
  company: z.string().min(1).optional(),
  engineer: z.string().min(1).optional(),
  project: z.string().min(1).optional(),
  sourceRevision: z.string().min(1).optional(),
  template: z.string().min(1).optional(),
  fields: z.record(z.string(), z.string()).default({}),
});

export const schematicIntentEndpointSchema = z.object({
  componentId: id,
  pinNumber: z.string().min(1),
});

export const schematicIntentPinBindingSchema = z.object({
  number: z.string().min(1),
  name: z.string().optional(),
  role: z.string().min(1).optional(),
  electricalType: z.string().min(1).optional(),
  requiredNetId: id.optional(),
  noConnect: z.boolean().default(false),
});

export const schematicIntentSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  id,
  title: z.string().min(1),
  drawingSheet: schematicDrawingSheetSchema.optional(),
  unallocatedRequirementIds: z.array(id).default([]),
  sheets: z
    .array(
      z
        .object({
          id,
          name: z.string().min(1),
          file: z.string().min(1),
          parentId: id.optional(),
          purpose: z.string().min(1).optional(),
        })
        .merge(traceSchema),
    )
    .min(1),
  components: z.array(
    z
      .object({
        id,
        reference: z.string().min(1),
        value: z.string().default(''),
        sheetId: id,
        componentId: id.optional(),
        symbol: schematicIntentAssetReferenceSchema,
        footprint: schematicIntentAssetReferenceSchema,
        fields: z.record(z.string(), z.string()).default({}),
        pins: z.array(schematicIntentPinBindingSchema).min(1),
      })
      .merge(traceSchema),
  ),
  nets: z.array(
    z
      .object({
        id,
        name: z.string().min(1),
        sheetId: id.optional(),
        domain: z
          .enum(['power', 'ground', 'signal', 'interface', 'clock', 'reset', 'analog'])
          .default('signal'),
        required: z.boolean().default(false),
      })
      .merge(traceSchema),
  ),
  connections: z.array(
    z
      .object({
        id,
        netId: id,
        endpoints: z.array(schematicIntentEndpointSchema).min(1),
      })
      .merge(traceSchema),
  ),
  supportCircuits: z
    .array(
      z
        .object({
          id,
          kind: z.string().min(1),
          sheetId: id,
          generatedComponentIds: z.array(id).default([]),
          netIds: z.array(id).default([]),
        })
        .merge(traceSchema),
    )
    .default([]),
  layoutHints: z
    .array(
      z.object({
        id,
        kind: z.enum(['relative-placement', 'sheet-region', 'left-to-right-flow']),
        objectIds: z.array(id).min(1),
        xMm: z.number().optional(),
        yMm: z.number().optional(),
      }),
    )
    .default([]),
  approvalGates: z
    .array(
      z.object({
        id,
        check: z.string().min(1),
        status: z.enum(['passed', 'warning', 'blocked']),
        findingIds: z.array(id).default([]),
      }),
    )
    .default([]),
});

export const schematicIntentFindingSchema = z.object({
  code: id,
  severity: z.enum(['info', 'warning', 'error']),
  location: z.object({
    objectType: z.string().min(1),
    objectId: id.optional(),
    path: z.string().min(1).optional(),
  }),
  message: z.string().min(1),
  remediation: z.string().min(1),
});

export const schematicIntentValidationReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  valid: z.boolean(),
  findings: z.array(schematicIntentFindingSchema),
});

export const schematicProductionQualityCategorySchema = z.object({
  id,
  name: z.string().min(1),
  score: z.number().int().min(0).max(100),
  passed: z.boolean(),
  summary: z.string().min(1),
});

export const schematicProductionQualitySchema = z.object({
  threshold: z.number().int().min(0).max(100),
  overallScore: z.number().int().min(0).max(100),
  passed: z.boolean(),
  categories: z.array(schematicProductionQualityCategorySchema).min(1),
});

export const schematicPatternSummarySchema = z.object({
  id,
  name: z.string().min(1),
  description: z.string().min(1),
  requiredOptions: z.array(z.string().min(1)),
});

export const schematicPatternDraftResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  patternId: id,
  intent: schematicIntentSchema,
  validation: schematicIntentValidationReportSchema,
});

export const schematicWritePreviewSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  valid: z.boolean(),
  rootSheetId: id,
  drawingSheet: schematicDrawingSheetSchema.extend({
    resolvedTitle: z.string().min(1),
    requiredFieldsPresent: z.boolean(),
  }),
  sheets: z.array(
    z.object({
      id,
      name: z.string().min(1),
      file: z.string().min(1),
      parentId: id.optional(),
      componentCount: z.number().int().nonnegative(),
      childSheetCount: z.number().int().nonnegative(),
    }),
  ),
  componentCount: z.number().int().nonnegative(),
  netCount: z.number().int().nonnegative(),
  connectionCount: z.number().int().nonnegative(),
  placementPlan: z.object({
    gridMm: z.number().positive(),
    componentPlacements: z.array(
      z.object({
        componentId: id,
        reference: z.string().min(1),
        sheetId: id,
        region: z.enum([
          'left-edge',
          'center-control',
          'right-output',
          'top-rail',
          'bottom-ground',
        ]),
        xMm: z.number(),
        yMm: z.number(),
        widthMm: z.number().positive(),
        heightMm: z.number().positive(),
        symbolId: id.optional(),
        libraryId: z.string().min(1).optional(),
        geometrySource: z.enum(['catalog', 'intent-generated']),
        pinPlacements: z.array(
          z.object({
            number: z.string().min(1),
            name: z.string(),
            electricalType: z.string().min(1),
            hidden: z.boolean(),
            xMm: z.number(),
            yMm: z.number(),
            angleDeg: z.number(),
            lengthMm: z.number().nonnegative(),
            graphicEndXmm: z.number(),
            graphicEndYmm: z.number(),
            source: z.enum(['catalog', 'intent-generated']),
          }),
        ),
        reason: z.string().min(1),
      }),
    ),
  }),
  wiringPlan: z.object({
    gridMm: z.number().positive(),
    netRoutes: z.array(
      z.object({
        netId: id,
        name: z.string().min(1),
        sheetId: id.optional(),
        domain: z.enum(['power', 'ground', 'signal', 'interface', 'clock', 'reset', 'analog']),
        style: z.enum([
          'orthogonal-wire',
          'local-label',
          'global-label',
          'power-symbol',
          'ground-symbol',
          'no-connect',
        ]),
        segmentCount: z.number().int().nonnegative(),
        junctionCount: z.number().int().nonnegative(),
        label: z.string().min(1).optional(),
        reason: z.string().min(1),
      }),
    ),
    noConnects: z.array(
      z.object({
        componentId: id,
        pinNumber: z.string().min(1),
        reason: z.string().min(1),
      }),
    ),
  }),
  hierarchyPlan: z.object({
    sheetPorts: z.array(
      z.object({
        sheetId: id,
        parentSheetId: id,
        netId: id,
        name: z.string().min(1),
        direction: z.enum(['input', 'output', 'bidirectional']),
        side: z.enum(['left', 'right']),
        xMm: z.number(),
        yMm: z.number(),
        reason: z.string().min(1),
      }),
    ),
  }),
  productionQuality: schematicProductionQualitySchema,
  findings: z.array(schematicIntentFindingSchema),
});

export const schematicWriteResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  rootPath: z.string().min(1),
  writtenFiles: z.array(z.string().min(1)),
  deterministic: z.boolean(),
  preview: schematicWritePreviewSchema.optional(),
});

export type SchematicIntentEndpoint = z.infer<typeof schematicIntentEndpointSchema>;
export type SchematicIntentPinBinding = z.infer<typeof schematicIntentPinBindingSchema>;
export type SchematicDrawingSheet = z.infer<typeof schematicDrawingSheetSchema>;
export type SchematicIntent = z.infer<typeof schematicIntentSchema>;
export type SchematicIntentFinding = z.infer<typeof schematicIntentFindingSchema>;
export type SchematicIntentValidationReport = z.infer<typeof schematicIntentValidationReportSchema>;
export type SchematicProductionQualityCategory = z.infer<
  typeof schematicProductionQualityCategorySchema
>;
export type SchematicProductionQuality = z.infer<typeof schematicProductionQualitySchema>;
export type SchematicPatternSummary = z.infer<typeof schematicPatternSummarySchema>;
export type SchematicPatternDraftResult = z.infer<typeof schematicPatternDraftResultSchema>;
export type SchematicWritePreview = z.infer<typeof schematicWritePreviewSchema>;
export type SchematicWriteResult = z.infer<typeof schematicWriteResultSchema>;
