import { z } from 'zod';

const pointSchema = z.object({ x: z.number(), y: z.number(), unit: z.literal('mm') });
const sourceSchema = z.object({ path: z.string().min(1), uuid: z.string().min(1) });
const diagnosticSchema = z.object({
  code: z.string(),
  severity: z.enum(['info', 'warning', 'error']),
  message: z.string(),
});

export const schematicReadModelSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string().min(1),
  sourceHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  kicadVersion: z.string(),
  drawingSheet: z
    .object({
      paper: z.string().min(1).optional(),
      title: z.string().min(1).optional(),
      revision: z.string().min(1).optional(),
      date: z.string().min(1).optional(),
      company: z.string().min(1).optional(),
      comments: z.array(z.string().min(1)),
    })
    .optional(),
  sheets: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      file: z.string(),
      parentId: z.string().optional(),
      source: sourceSchema,
    }),
  ),
  symbols: z.array(
    z.object({
      id: z.string(),
      reference: z.string(),
      value: z.string(),
      libraryId: z.string(),
      position: pointSchema,
      pins: z.array(
        z.object({
          number: z.string(),
          name: z.string(),
          electricalType: z.string(),
          position: pointSchema.optional(),
        }),
      ),
      source: sourceSchema,
    }),
  ),
  wires: z.array(
    z.object({ id: z.string(), points: z.array(pointSchema).min(2), source: sourceSchema }),
  ),
  labels: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      kind: z.enum(['local', 'global', 'hierarchical']),
      position: pointSchema,
      source: sourceSchema,
    }),
  ),
  junctions: z.array(z.object({ position: pointSchema, source: sourceSchema })),
  diagnostics: z.array(diagnosticSchema),
});

export const normalizedEndpointSchema = z.object({
  symbolId: z.string(),
  reference: z.string(),
  pinNumber: z.string(),
  pinName: z.string(),
  electricalType: z.string(),
});
export const normalizedNetlistSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string(),
  sourceHash: z.string(),
  nets: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      aliases: z.array(z.string()),
      endpoints: z.array(normalizedEndpointSchema),
      wireIds: z.array(z.string()),
    }),
  ),
  unconnectedPins: z.array(normalizedEndpointSchema),
  diagnostics: z.array(
    diagnosticSchema.omit({ severity: true }).extend({ severity: z.enum(['warning', 'error']) }),
  ),
});
export const schematicSummarySchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string(),
  sourceHash: z.string(),
  counts: z.object({
    sheets: z.number(),
    symbols: z.number(),
    nets: z.number(),
    pins: z.number(),
    unconnectedPins: z.number(),
  }),
  powerRails: z.array(z.string()),
  interfaces: z.array(z.string()),
  components: z.array(
    z.object({
      id: z.string(),
      reference: z.string(),
      value: z.string(),
      libraryId: z.string(),
      pinCount: z.number(),
    }),
  ),
  unconnectedPins: z.array(normalizedEndpointSchema),
  diagnostics: z.array(diagnosticSchema),
});

export const schematicHierarchyFindingSchema = z.object({
  code: z.string().min(1),
  severity: z.enum(['info', 'warning', 'error']),
  sheetId: z.string().min(1).optional(),
  path: z.string().min(1).optional(),
  message: z.string().min(1),
  remediation: z.string().min(1),
});

export const schematicHierarchyReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string().min(1),
  sourceHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  valid: z.boolean(),
  rootSheetId: z.string().min(1),
  pageCount: z.number().int().nonnegative(),
  pageOrder: z.array(z.string().min(1)),
  sheets: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      file: z.string().min(1),
      parentId: z.string().min(1).optional(),
      depth: z.number().int().nonnegative(),
      page: z.number().int().positive(),
      childSheetIds: z.array(z.string().min(1)),
      componentCount: z.number().int().nonnegative(),
      labelCount: z.number().int().nonnegative(),
      globalLabelCount: z.number().int().nonnegative(),
      hierarchicalLabelCount: z.number().int().nonnegative(),
    }),
  ),
  crossSheetNets: z.array(
    z.object({
      name: z.string().min(1),
      kind: z.enum(['global', 'hierarchical', 'mixed']),
      sheetIds: z.array(z.string().min(1)).min(2),
      sheetFiles: z.array(z.string().min(1)).min(2),
      labelCount: z.number().int().positive(),
      connectedByNetlist: z.boolean(),
    }),
  ),
  unresolvedCrossSheetLabels: z.array(
    z.object({
      name: z.string().min(1),
      kind: z.enum(['hierarchical']),
      sheetId: z.string().min(1),
      sheetFile: z.string().min(1),
      labelCount: z.number().int().positive(),
    }),
  ),
  findings: z.array(schematicHierarchyFindingSchema),
});

export type SchematicReadModel = z.infer<typeof schematicReadModelSchema>;
export type NormalizedNetlist = z.infer<typeof normalizedNetlistSchema>;
export type SchematicSummary = z.infer<typeof schematicSummarySchema>;
export type SchematicHierarchyFinding = z.infer<typeof schematicHierarchyFindingSchema>;
export type SchematicHierarchyReport = z.infer<typeof schematicHierarchyReportSchema>;
