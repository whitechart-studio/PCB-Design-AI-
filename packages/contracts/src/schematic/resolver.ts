import { z } from 'zod';

const id = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9._:/-]+$/);

export const schematicResolvedEndpointCandidateSchema = z.object({
  symbolId: id,
  libraryId: z.string().min(1),
  symbolName: z.string().min(1),
  pinNumber: z.string().min(1),
  pinName: z.string(),
  electricalType: z.string().min(1),
  confidence: z.number().min(0).max(1),
  matchedFields: z.array(z.string().min(1)),
});

export const schematicResolvedReferenceSchema = z.object({
  raw: z.string().min(1),
  kind: z.enum(['endpoint', 'net', 'unknown']),
  status: z.enum(['resolved', 'ambiguous', 'unresolved']),
  candidates: z.array(schematicResolvedEndpointCandidateSchema).default([]),
  net: z
    .object({
      name: z.string().min(1),
      role: z.enum(['power', 'ground', 'signal', 'interface', 'clock', 'reset', 'analog']),
      aliases: z.array(z.string().min(1)).default([]),
    })
    .optional(),
});

export const schematicResolverFindingSchema = z.object({
  code: id,
  severity: z.enum(['info', 'warning', 'error']),
  message: z.string().min(1),
  remediation: z.string().min(1),
});

export const schematicResolverResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  expression: z.string().min(1),
  status: z.enum(['resolved', 'ambiguous', 'unresolved', 'invalid']),
  references: z.array(schematicResolvedReferenceSchema),
  findings: z.array(schematicResolverFindingSchema),
});

export type SchematicResolvedEndpointCandidate = z.infer<
  typeof schematicResolvedEndpointCandidateSchema
>;
export type SchematicResolvedReference = z.infer<typeof schematicResolvedReferenceSchema>;
export type SchematicResolverFinding = z.infer<typeof schematicResolverFindingSchema>;
export type SchematicResolverResult = z.infer<typeof schematicResolverResultSchema>;
