import { z } from 'zod';
import { projectPathSchema } from '../common/path.js';

export const runCheckInputSchema = z.object({
  path: projectPathSchema,
  severity: z.enum(['all', 'warning', 'error']).default('all'),
  failOn: z.enum(['error', 'warning', 'never']).default('error'),
});
export type CheckFailurePolicy = 'error' | 'warning' | 'never';
export const checkFindingSchema = z.object({
  id: z.string().optional(),
  code: z.string(),
  severity: z.enum(['info', 'warning', 'error']),
  message: z.string(),
  rule: z.string().optional(),
  sheetPath: z.string().optional(),
  category: z.enum(['electrical', 'fabrication', 'assembly', 'mechanical']).optional(),
  layers: z.array(z.string()).optional(),
  excluded: z.boolean().optional(),
  objects: z
    .array(
      z.object({
        uuid: z.string().optional(),
        description: z.string(),
        layer: z.string().optional(),
        position: z.object({ x: z.number(), y: z.number(), unit: z.literal('mm') }).optional(),
      }),
    )
    .optional(),
  remediation: z.string().optional(),
});
export const checkReportSchema = z.object({
  kind: z.enum(['erc', 'drc']),
  source: z.string(),
  passed: z.boolean(),
  findings: z.array(checkFindingSchema),
  counts: z
    .object({
      total: z.number(),
      error: z.number(),
      warning: z.number(),
      info: z.number(),
      excluded: z.number(),
    })
    .optional(),
  provenance: z
    .object({
      schema: z.string(),
      kicadVersion: z.string(),
      coordinateUnits: z.literal('mm'),
      reportSource: z.string(),
      reportHash: z
        .string()
        .regex(/^sha256:[a-f0-9]{64}$/)
        .optional(),
      parserVersion: z.string().optional(),
    })
    .optional(),
  generatedAt: z.string().datetime(),
});
export type CheckFinding = z.infer<typeof checkFindingSchema>;
export type CheckReport = z.infer<typeof checkReportSchema>;

export const engineeringErcPolicySchema = z.object({
  schemaVersion: z.literal('1.0'),
  failOn: z.enum(['error', 'warning', 'never']).default('error'),
  pullUpOhms: z
    .object({ minimum: z.number().positive(), maximum: z.number().positive() })
    .default({ minimum: 1000, maximum: 10000 }),
  suppressions: z
    .array(
      z.object({
        code: z.string().min(1),
        scope: z.string().min(1),
        justification: z.string().min(10),
      }),
    )
    .default([]),
});
export type EngineeringErcPolicy = z.infer<typeof engineeringErcPolicySchema>;
