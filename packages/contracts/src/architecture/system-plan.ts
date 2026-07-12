import { z } from 'zod';
import {
  normalizedEngineeringQuantitySchema,
  policyValueSchema,
} from '../requirements/requirements.js';

const id = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9._:-]+$/);
export const architecturePortSchema = z.object({
  id,
  name: z.string().min(1),
  direction: z.enum(['input', 'output', 'bidirectional', 'power-input', 'power-output']),
  kind: z.enum(['power', 'analog', 'digital', 'communication', 'mechanical']),
  protocol: z.string().optional(),
  constraints: z.array(z.string()).default([]),
});
export const architectureBlockSchema = z.object({
  id,
  name: z.string().min(1),
  purpose: z.string().min(1),
  parentId: id.nullable(),
  ports: z.array(architecturePortSchema).default([]),
  constraints: z
    .array(z.object({ path: z.string(), value: policyValueSchema, sourceRequirementId: id }))
    .default([]),
});
export const architectureIntentSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  allocationMode: z.enum(['automatic', 'explicit']).default('automatic'),
  blocks: z.array(architectureBlockSchema.omit({ constraints: true })).default([]),
  allocations: z
    .array(z.object({ requirementId: id, blockId: id, rationale: z.string().min(1) }))
    .default([]),
});
export const systemPlanSchema = z.object({
  schemaVersion: z.literal('1.0'),
  id,
  specification: z.object({ id, version: z.string() }),
  status: z.enum(['ready', 'blocked']),
  blocks: z.array(architectureBlockSchema),
  interfaces: z.array(
    z.object({
      id,
      protocol: z.string(),
      endpoints: z.array(z.object({ blockId: id, portId: id })).min(2),
      constraints: z.array(z.string()).default([]),
    }),
  ),
  powerDomains: z.array(
    z.object({
      id,
      railId: id,
      nominal: normalizedEngineeringQuantitySchema,
      sourceBlockId: id,
      memberBlockIds: z.array(id),
    }),
  ),
  requirements: z.array(
    z.object({ id, path: z.string(), statement: z.string(), value: policyValueSchema.optional() }),
  ),
  allocations: z.array(
    z.object({
      requirementId: id,
      blockId: id.nullable(),
      status: z.enum(['allocated', 'unresolved']),
      rationale: z.string(),
    }),
  ),
  schematicApproval: z.object({
    allowed: z.boolean(),
    blockers: z.array(
      z.object({
        code: z.literal('UNRESOLVED_ALLOCATION'),
        requirementId: id,
        message: z.string(),
      }),
    ),
  }),
});

export type ArchitectureIntent = z.infer<typeof architectureIntentSchema>;
export type SystemPlan = z.infer<typeof systemPlanSchema>;
