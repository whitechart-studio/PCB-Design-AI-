import { z } from 'zod';
import { projectPathSchema } from '../common/path.js';

export const runCheckInputSchema = z.object({
  path: projectPathSchema,
  severity: z.enum(['all', 'warning', 'error']).default('all'),
});
export const checkFindingSchema = z.object({
  code: z.string(),
  severity: z.enum(['info', 'warning', 'error']),
  message: z.string(),
  rule: z.string().optional(),
});
export const checkReportSchema = z.object({
  kind: z.enum(['erc', 'drc']),
  source: z.string(),
  passed: z.boolean(),
  findings: z.array(checkFindingSchema),
  generatedAt: z.string().datetime(),
});
export type CheckFinding = z.infer<typeof checkFindingSchema>;
export type CheckReport = z.infer<typeof checkReportSchema>;
