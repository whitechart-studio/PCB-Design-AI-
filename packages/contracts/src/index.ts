import { z } from 'zod';

export const projectPathSchema = z
  .string()
  .min(1)
  .describe('Path to a KiCad project or design file');
export const inspectProjectInputSchema = z.object({ path: projectPathSchema });
export const runCheckInputSchema = z.object({
  path: projectPathSchema,
  severity: z.enum(['all', 'warning', 'error']).default('all'),
});
export const projectSummarySchema = z.object({
  projectPath: z.string(),
  projectName: z.string(),
  files: z.array(z.object({ kind: z.enum(['project', 'schematic', 'board']), path: z.string() })),
  kicadVersion: z.string(),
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
export type ProjectSummary = z.infer<typeof projectSummarySchema>;
export type CheckFinding = z.infer<typeof checkFindingSchema>;
export type CheckReport = z.infer<typeof checkReportSchema>;
