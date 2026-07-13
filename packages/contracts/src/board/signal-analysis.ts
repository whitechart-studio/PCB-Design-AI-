import { z } from 'zod';

const role = z.enum(['power', 'ground', 'clock', 'high-speed', 'sensitive', 'general']);
const positive = z.number().finite().positive();
const nonnegative = z.number().finite().nonnegative();

export const boardAnalysisProfileSchema = z.object({
  schemaVersion: z.literal('1.0'),
  name: z.string().min(1),
  assumptions: z.array(z.string().min(1)).default([]),
  limits: z.object({
    maximumViaCount: z.number().int().nonnegative(),
    minimumNeckdownRatio: z.number().positive().max(1),
    minimumEdgeDistanceMm: nonnegative,
    maximumEstimatedTemperatureRiseC: positive,
    maximumLoopProxyMm2: positive,
    minimumClearanceMmPerVolt: nonnegative,
    minimumSensitiveSeparationMm: nonnegative,
  }),
  nets: z.array(
    z.object({
      net: z.string().min(1),
      role,
      expectedCurrentA: nonnegative.optional(),
      voltageV: nonnegative.optional(),
      maximumLengthMm: positive.optional(),
      maximumViaCount: z.number().int().nonnegative().optional(),
      referenceNets: z.array(z.string().min(1)).default([]),
    }),
  ),
});

const quantity = z.object({ value: z.number().finite(), unit: z.string().min(1) });
export const boardAnalysisReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string(),
  sourceHash: z.string(),
  profile: z.string(),
  readOnly: z.literal(true),
  assumptions: z.array(z.string()),
  nets: z.array(
    z.object({
      net: z.string(),
      role,
      trackLengthMm: nonnegative,
      minimumWidthMm: nonnegative,
      maximumWidthMm: nonnegative,
      viaCount: z.number().int().nonnegative(),
      padCount: z.number().int().nonnegative(),
      layers: z.array(z.string()),
      estimatedCurrentCapacityA: nonnegative.optional(),
      estimatedTemperatureRiseC: nonnegative.optional(),
    }),
  ),
  findings: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      severity: z.enum(['info', 'warning', 'error']),
      category: z.enum(['routing', 'power', 'thermal', 'emc', 'return-path']),
      net: z.string().optional(),
      geometryIds: z.array(z.string()),
      message: z.string(),
      rationale: z.string(),
      confidence: z.enum(['high', 'medium', 'low']),
      method: z.enum(['geometric', 'engineering-estimate', 'evidence-gap']),
      measured: quantity.optional(),
      limit: quantity.optional(),
      remediation: z.string(),
    }),
  ),
  passed: z.boolean(),
});

export type BoardAnalysisProfile = z.infer<typeof boardAnalysisProfileSchema>;
export type BoardAnalysisReport = z.infer<typeof boardAnalysisReportSchema>;
