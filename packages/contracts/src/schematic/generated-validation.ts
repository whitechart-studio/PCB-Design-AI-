import { z } from 'zod';
import { schematicIntentFindingSchema } from './intent.js';

const id = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9._:/-]+$/);

const fingerprint = z.string().regex(/^sha256:[a-f0-9]{64}$/);

export const generatedSchematicArtifactSchema = z.object({
  kind: z.enum(['manifest', 'svg', 'json']),
  path: z.string().min(1),
  fingerprint,
});

export const generatedSchematicValidationManifestSchema = z.object({
  schemaVersion: z.literal('1.0'),
  intentId: id,
  valid: z.boolean(),
  intentFingerprint: fingerprint,
  schematicPath: z.string().min(1),
  schematicFingerprint: fingerprint,
  kicadVersion: z.string().min(1),
  validatedAt: z.string().datetime(),
  checks: z.object({
    intent: z.object({ passed: z.boolean(), findingCount: z.number().int().nonnegative() }),
    netlist: z.object({ passed: z.boolean(), findingCount: z.number().int().nonnegative() }),
    erc: z.object({
      status: z.enum(['not-run', 'passed', 'failed']),
      findingCount: z.number().int().nonnegative(),
    }),
    artifacts: z.object({ passed: z.boolean(), paths: z.array(z.string()) }),
  }),
  findings: z.array(schematicIntentFindingSchema),
  artifacts: z.array(generatedSchematicArtifactSchema),
});

export type GeneratedSchematicArtifact = z.infer<typeof generatedSchematicArtifactSchema>;
export type GeneratedSchematicValidationManifest = z.infer<
  typeof generatedSchematicValidationManifestSchema
>;
