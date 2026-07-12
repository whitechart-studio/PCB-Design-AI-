import { z } from 'zod';

export const errorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'WORKSPACE_VIOLATION',
  'CAPABILITY_UNAVAILABLE',
  'ENGINEERING_VALIDATION_FAILED',
  'EXTERNAL_TOOL_FAILED',
  'OPERATION_TIMEOUT',
  'OPERATION_CANCELLED',
  'OUTPUT_LIMIT_EXCEEDED',
  'INTERNAL_ERROR',
]);

export const errorDetailSchema = z
  .object({
    code: errorCodeSchema,
    severity: z.enum(['warning', 'error']),
    message: z.string(),
    remediation: z.string().optional(),
    correlationId: z.string().optional(),
  })
  .passthrough();

export const errorEnvelopeSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    ok: z.literal(false),
    error: errorDetailSchema,
    timestamp: z.string().datetime(),
  })
  .passthrough();

export type ErrorCode = z.infer<typeof errorCodeSchema>;
export type ErrorDetail = z.infer<typeof errorDetailSchema>;
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;
