import { z } from 'zod';

const point = z.object({ x: z.number(), y: z.number(), unit: z.literal('mm') });
const source = z.object({ path: z.string(), uuid: z.string() });
const diagnostic = z.object({
  code: z.string(),
  severity: z.enum(['info', 'warning', 'error']),
  message: z.string(),
});
const geometry = z.object({
  id: z.string(),
  kind: z.enum(['line', 'rect', 'circle', 'arc', 'polygon']),
  layer: z.string(),
  points: z.array(point),
  source,
});

export const boardReadModelSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string(),
  sourceHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  kicadVersion: z.string(),
  thicknessMm: z.number().positive(),
  layers: z.array(
    z.object({ id: z.number().int(), name: z.string(), type: z.string(), copper: z.boolean() }),
  ),
  nets: z.array(z.object({ id: z.number().int(), name: z.string() })),
  footprints: z.array(
    z.object({
      id: z.string(),
      libraryId: z.string(),
      reference: z.string(),
      value: z.string(),
      layer: z.string(),
      position: point,
      rotationDeg: z.number().finite().optional(),
      models: z
        .array(
          z.object({
            path: z.string(),
            offsetMm: z.object({ x: z.number(), y: z.number(), z: z.number() }),
            scale: z.object({ x: z.number(), y: z.number(), z: z.number() }),
            rotationDeg: z.object({ x: z.number(), y: z.number(), z: z.number() }),
          }),
        )
        .optional(),
      source,
      pads: z.array(
        z.object({
          id: z.string(),
          number: z.string(),
          type: z.string(),
          shape: z.string(),
          position: point,
          size: z.object({ x: z.number(), y: z.number(), unit: z.literal('mm') }).optional(),
          drillMm: z.number().positive().optional(),
          netId: z.number().int().optional(),
          source,
        }),
      ),
    }),
  ),
  tracks: z.array(
    z.object({
      id: z.string(),
      start: point,
      end: point,
      widthMm: z.number().positive(),
      layer: z.string(),
      netId: z.number().int(),
      source,
    }),
  ),
  vias: z.array(
    z.object({
      id: z.string(),
      position: point,
      sizeMm: z.number().positive(),
      drillMm: z.number().positive(),
      layers: z.array(z.string()),
      netId: z.number().int(),
      source,
    }),
  ),
  zones: z.array(
    z.object({
      id: z.string(),
      netId: z.number().int(),
      netName: z.string(),
      layers: z.array(z.string()),
      keepout: z.boolean(),
      polygon: z.array(point),
      source,
    }),
  ),
  graphics: z.array(geometry),
  groups: z.array(
    z.object({ id: z.string(), name: z.string(), members: z.array(z.string()), source }),
  ),
  dimensions: z.array(
    z.object({
      id: z.string(),
      type: z.string(),
      layer: z.string(),
      points: z.array(point),
      source,
    }),
  ),
  rules: z.object({
    netClasses: z.array(
      z.object({
        name: z.string(),
        clearanceMm: z.number().nonnegative().optional(),
        trackWidthMm: z.number().positive().optional(),
        viaSizeMm: z.number().positive().optional(),
        viaDrillMm: z.number().positive().optional(),
        nets: z.array(z.string()),
      }),
    ),
  }),
  stackup: z.object({
    finish: z.string().nullable(),
    layers: z.array(
      z.object({
        name: z.string(),
        type: z.string(),
        thicknessMm: z.number().nonnegative().nullable(),
        material: z.string().nullable(),
        epsilonR: z.number().positive().nullable(),
        lossTangent: z.number().nonnegative().nullable(),
        copperWeightOz: z.number().positive().nullable(),
      }),
    ),
  }),
  diagnostics: z.array(diagnostic),
});

export const mechanicalRequirementsSchema = z.object({
  schemaVersion: z.literal('1.0'),
  maximumWidthMm: z.number().positive().optional(),
  maximumHeightMm: z.number().positive().optional(),
  maximumThicknessMm: z.number().positive().optional(),
  minimumEdgeClearanceMm: z.number().nonnegative().default(0),
});
export const mechanicalReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string(),
  sourceHash: z.string(),
  validOutline: z.boolean(),
  widthMm: z.number().nonnegative(),
  heightMm: z.number().nonnegative(),
  areaMm2: z.number().nonnegative(),
  thicknessMm: z.number().positive(),
  contourCount: z.number().int().nonnegative(),
  cutoutCount: z.number().int().nonnegative(),
  mountingHoles: z.array(
    z.object({ footprintId: z.string(), position: point, drillMm: z.number().positive() }),
  ),
  keepouts: z.array(z.object({ id: z.string(), polygon: z.array(point) })),
  fixedMechanicalZones: z.array(
    z.object({ id: z.string(), layer: z.string(), points: z.array(point) }),
  ),
  findings: z.array(diagnostic.extend({ remediation: z.string() })),
});
export const fabricationProfileSchema = z.object({
  schemaVersion: z.literal('1.0'),
  name: z.string(),
  supportedLayerCounts: z.array(z.number().int().positive()),
  minimumThicknessMm: z.number().positive(),
  maximumThicknessMm: z.number().positive(),
  supportedMaterials: z.array(z.string()),
  supportedFinishes: z.array(z.string()),
  thicknessToleranceMm: z.number().nonnegative(),
});
export const impedanceIntentSchema = z.object({
  schemaVersion: z.literal('1.0'),
  constraints: z.array(
    z.object({
      netClass: z.string().min(1),
      impedanceOhms: z.number().positive(),
      tolerancePercent: z.number().nonnegative(),
      layers: z.array(z.string().min(1)).min(1),
    }),
  ),
});
export const stackupReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string(),
  sourceHash: z.string(),
  copperLayerCount: z.number().int(),
  declaredThicknessMm: z.number(),
  calculatedThicknessMm: z.number(),
  thicknessDeltaMm: z.number(),
  valid: z.boolean(),
  finish: z.string().nullable(),
  impedanceIntents: z.array(
    z.object({
      netClass: z.string(),
      impedanceOhms: z.number().positive(),
      tolerancePercent: z.number().nonnegative(),
      layers: z.array(z.string()),
    }),
  ),
  findings: z.array(diagnostic.extend({ remediation: z.string() })),
});
export type BoardReadModel = z.infer<typeof boardReadModelSchema>;
export type MechanicalReport = z.infer<typeof mechanicalReportSchema>;
export type StackupReport = z.infer<typeof stackupReportSchema>;
