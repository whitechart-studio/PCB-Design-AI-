import { z } from 'zod';

export const workspaceAccessSchema = z.enum(['read', 'write']);
export const workspaceCheckInputSchema = z.object({
  path: z.string().min(1),
  access: workspaceAccessSchema,
});
export const workspaceCheckReportSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    allowed: z.boolean(),
    access: workspaceAccessSchema,
    path: z.string(),
    diagnostic: z.string().optional(),
  })
  .passthrough();

export type WorkspaceAccess = z.infer<typeof workspaceAccessSchema>;
export type WorkspaceCheckReport = z.infer<typeof workspaceCheckReportSchema>;
