import { z } from 'zod';

const hashSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const findingSchema = z.object({
  code: z.string().min(1),
  severity: z.enum(['warning', 'error']),
  message: z.string().min(1),
  reference: z.string().min(1).optional(),
  remediation: z.string().min(1),
});

export const securityThreatModelSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourceRevision: z.string().min(1),
  remoteMcpEnabled: z.literal(false),
  browserGui: z.object({
    composeService: z.string().min(1),
    url: z.string().startsWith('http://127.0.0.1:'),
    localOnly: z.literal(true),
    remoteAccessRequiresAuth: z.literal(true),
  }),
  ipc: z.object({
    tokenOutputPolicy: z.literal('fingerprint-only'),
    multipleInstanceSelection: z.literal('explicit'),
  }),
  containers: z.array(
    z.object({
      service: z.string().min(1),
      composePath: z.string().min(1),
      dockerfilePath: z.string().min(1),
      networkMode: z.enum(['none', 'localhost-only']),
      noNewPrivileges: z.literal(true),
      publicPorts: z.array(z.string()).default([]),
    }),
  ),
  releasePlanPath: z.string().min(1),
  abuseCases: z.array(
    z.object({
      id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
      threat: z.string().min(1),
      mitigation: z.string().min(1),
      test: z.string().min(1),
    }),
  ),
});

export const securityHardeningReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourceRevision: z.string().min(1),
  passed: z.boolean(),
  summary: z.object({
    abuseCases: z.number().int().nonnegative(),
    containers: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
  remoteMcpEnabled: z.literal(false),
  findings: z.array(findingSchema),
  reportHash: hashSchema,
});

export type SecurityThreatModel = z.infer<typeof securityThreatModelSchema>;
export type SecurityHardeningReport = z.infer<typeof securityHardeningReportSchema>;
