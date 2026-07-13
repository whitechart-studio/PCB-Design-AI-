import { z } from 'zod';
import { manufacturingArtifactSchema, manufacturingExportManifestSchema } from './export.js';

const hashSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const jobIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);

export const manufacturingJobSchema = z.object({
  id: jobIdSchema,
  kind: z.literal('manufacturing-export'),
  boardPath: z.string().min(1),
  policyPath: z.string().min(1),
  outputDirectory: z.string().min(1),
  schematicPath: z.string().min(1).optional(),
  enabled: z.boolean().default(true),
});

export const manufacturingJobsetSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    name: z.string().min(1),
    sourceRevision: z.string().min(1),
    jobs: z.array(manufacturingJobSchema).min(1).max(50),
    release: z
      .object({
        outputDirectory: z.string().min(1),
        signing: z
          .object({
            mode: z.enum(['hash-only', 'external-detached']).default('hash-only'),
            signer: z.string().min(1).default('pcb-cli'),
          })
          .default({ mode: 'hash-only', signer: 'pcb-cli' }),
      })
      .optional(),
  })
  .superRefine((jobset, context) => {
    const duplicate = jobset.jobs
      .map((job) => job.id)
      .find((id, index, ids) => ids.indexOf(id) !== index);
    if (duplicate)
      context.addIssue({
        code: 'custom',
        path: ['jobs'],
        message: `Duplicate job id: ${duplicate}.`,
      });
  });

export const manufacturingJobsetPlanSchema = z.object({
  schemaVersion: z.literal('1.0'),
  jobset: z.string().min(1),
  sourceRevision: z.string().min(1),
  deterministic: z.literal(true),
  jobs: z.array(
    z.object({
      id: jobIdSchema,
      kind: z.literal('manufacturing-export'),
      status: z.enum(['ready', 'skipped']),
      boardPath: z.string().min(1),
      policyPath: z.string().min(1),
      outputDirectory: z.string().min(1),
      schematicPath: z.string().min(1).optional(),
    }),
  ),
  planHash: hashSchema,
});

export const manufacturingJobResultSchema = z.object({
  id: jobIdSchema,
  kind: z.literal('manufacturing-export'),
  status: z.enum(['passed', 'failed', 'skipped']),
  outputDirectory: z.string().min(1),
  manifest: manufacturingExportManifestSchema.optional(),
  error: z
    .object({
      code: z.string().min(1),
      message: z.string().min(1),
      remediation: z.string().min(1).optional(),
    })
    .optional(),
});

export const manufacturingJobsetResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  jobset: z.string().min(1),
  sourceRevision: z.string().min(1),
  deterministic: z.literal(true),
  passed: z.boolean(),
  partialFailuresRetained: z.literal(true),
  jobs: z.array(manufacturingJobResultSchema),
  toolVersions: z.array(z.object({ name: z.string().min(1), version: z.string().min(1) })),
  resultHash: hashSchema,
});

export const manufacturingReleaseBundleSchema = z.object({
  schemaVersion: z.literal('1.0'),
  jobset: z.string().min(1),
  sourceRevision: z.string().min(1),
  outputDirectory: z.string().min(1),
  released: z.boolean(),
  blockers: z.array(z.string().min(1)),
  manifestPath: z.string().min(1).optional(),
  checksumsPath: z.string().min(1).optional(),
  signaturePath: z.string().min(1).optional(),
  jobs: z.array(manufacturingJobResultSchema),
  artifacts: z.array(
    manufacturingArtifactSchema.extend({
      jobId: jobIdSchema,
      sourcePath: z.string().min(1),
    }),
  ),
  toolVersions: z.array(z.object({ name: z.string().min(1), version: z.string().min(1) })),
  signing: z.object({
    mode: z.enum(['hash-only', 'external-detached']),
    signer: z.string().min(1),
    signature: hashSchema,
  }),
  releaseHash: hashSchema,
});

export type ManufacturingJob = z.infer<typeof manufacturingJobSchema>;
export type ManufacturingJobset = z.infer<typeof manufacturingJobsetSchema>;
export type ManufacturingJobsetPlan = z.infer<typeof manufacturingJobsetPlanSchema>;
export type ManufacturingJobResult = z.infer<typeof manufacturingJobResultSchema>;
export type ManufacturingJobsetResult = z.infer<typeof manufacturingJobsetResultSchema>;
export type ManufacturingReleaseBundle = z.infer<typeof manufacturingReleaseBundleSchema>;
