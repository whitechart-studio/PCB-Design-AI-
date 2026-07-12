import { z } from 'zod';
import { projectPathSchema } from '../common/path.js';

export const inspectProjectInputSchema = z.object({ path: projectPathSchema });
export const projectSummarySchema = z.object({
  projectPath: z.string(),
  projectName: z.string(),
  files: z.array(z.object({ kind: z.enum(['project', 'schematic', 'board']), path: z.string() })),
  kicadVersion: z.string(),
});
export type ProjectSummary = z.infer<typeof projectSummarySchema>;
