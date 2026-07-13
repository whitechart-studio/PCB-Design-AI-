import { z } from 'zod';

export const kicadIpcQueryInstanceSchema = z.object({
  instanceId: z.string().regex(/^ipc:[a-f0-9]{16}$/),
  endpointFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  mode: z.enum(['gui', 'headless']),
  authenticationAvailable: z.boolean(),
  selected: z.boolean(),
});

export const kicadIpcQueryDiscoverySchema = z.object({
  schemaVersion: z.literal('1.0'),
  instances: z.array(kicadIpcQueryInstanceSchema),
  selectionRequired: z.boolean(),
  tokenRedacted: z.literal(true),
});

export const kicadIpcQueryOperationSchema = z.enum(['get-version', 'get-open-documents']);

export const kicadIpcQueryResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  instanceId: z.string(),
  operation: kicadIpcQueryOperationSchema,
  apiVersion: z.string(),
  kicadVersion: z.string(),
  attempts: z.number().int().positive(),
  data: z.unknown(),
});

export type KicadIpcQueryInstance = z.infer<typeof kicadIpcQueryInstanceSchema>;
export type KicadIpcQueryDiscovery = z.infer<typeof kicadIpcQueryDiscoverySchema>;
export type KicadIpcQueryOperation = z.infer<typeof kicadIpcQueryOperationSchema>;
export type KicadIpcQueryResult = z.infer<typeof kicadIpcQueryResultSchema>;
