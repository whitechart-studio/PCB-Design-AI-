import { z } from 'zod';

export const capabilityDiagnosticSchema = z.object({
  code: z.string(),
  severity: z.enum(['info', 'warning', 'error']),
  message: z.string(),
  remediation: z.string().optional(),
});

export const runtimeCapabilityReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  status: z.enum(['ready', 'degraded', 'unavailable', 'incompatible']),
  runtime: z.object({
    mode: z.enum(['native', 'container']),
    executable: z.string(),
    platform: z.string(),
    architecture: z.string(),
  }),
  kicad: z.object({
    version: z.string().nullable(),
    major: z.number().int().nullable(),
    supported: z.boolean(),
  }),
  commands: z.record(z.string(), z.boolean()),
  features: z.object({
    erc: z.boolean(),
    drc: z.boolean(),
    gerberExport: z.boolean(),
    stepExport: z.boolean(),
    ipcApi: z.boolean(),
  }),
  libraries: z.object({
    symbols: z.string().nullable(),
    footprints: z.string().nullable(),
    templates: z.string().nullable(),
    models3d: z.string().nullable(),
    source: z.enum(['environment', 'convention', 'unknown']),
  }),
  diagnostics: z.array(capabilityDiagnosticSchema),
  detectedAt: z.string().datetime(),
});

export type RuntimeCapabilityReport = z.infer<typeof runtimeCapabilityReportSchema>;
export type CapabilityDiagnostic = z.infer<typeof capabilityDiagnosticSchema>;
