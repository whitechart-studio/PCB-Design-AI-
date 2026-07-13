import { z } from 'zod';

const hashSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const findingSchema = z.object({
  code: z.string().min(1),
  severity: z.enum(['warning', 'error']),
  message: z.string().min(1),
  reference: z.string().min(1).optional(),
  remediation: z.string().min(1),
});

export const operationsDiagnosticsRequestSchema = z.object({
  schemaVersion: z.literal('1.0'),
  correlationId: z.string().min(1).default('diagnostics-local'),
  packageManifests: z.array(z.string().min(1)).min(1).max(20),
  environmentKeys: z.array(z.string().min(1)).max(50).default([]),
});

export const operationsDiagnosticsReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  correlationId: z.string().min(1),
  stdoutPolicy: z.literal('mcp-stdio-protocol-clean'),
  redactionPolicy: z.literal('secret-and-path-values-redacted'),
  runtime: z.object({
    node: z.string().min(1),
    platform: z.string().min(1),
    architecture: z.string().min(1),
    cwd: z.literal('[redacted-workspace]'),
  }),
  packages: z.array(
    z.object({
      name: z.string().min(1),
      version: z.string().min(1),
      private: z.boolean(),
      bins: z.array(z.string().min(1)),
      manifestPath: z.string().min(1),
    }),
  ),
  environment: z.array(
    z.object({
      key: z.string().min(1),
      value: z.string().min(1),
      redacted: z.boolean(),
    }),
  ),
  timings: z.array(
    z.object({
      operation: z.string().min(1),
      durationMs: z.number().int().nonnegative(),
    }),
  ),
  findings: z.array(findingSchema),
  reportHash: hashSchema,
});

export const distributionReleasePlanSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    releaseId: idSchema,
    version: z.string().min(1),
    sourceRevision: z.string().min(1),
    packages: z
      .array(
        z.object({
          name: z.string().min(1),
          manifestPath: z.string().min(1),
          binary: z.string().min(1),
          platform: z.enum(['node20', 'node22', 'container']),
        }),
      )
      .min(1),
    artifacts: z
      .array(
        z.object({
          id: idSchema,
          path: z.string().min(1),
          kind: z.enum(['package', 'container-image', 'checksum', 'sbom', 'provenance']),
          reproducible: z.literal(true),
          signed: z.boolean(),
        }),
      )
      .min(1),
    smokeTests: z.array(z.string().min(1)).min(1),
    rollback: z.object({
      documented: z.literal(true),
      procedurePath: z.string().min(1),
    }),
    automation: z.object({
      workflowPath: z.string().min(1),
      permissions: z.array(z.string().min(1)).min(1),
      leastPrivileged: z.literal(true),
    }),
  })
  .superRefine((plan, context) => {
    for (const kind of ['checksum', 'sbom', 'provenance'] as const)
      if (!plan.artifacts.some((artifact) => artifact.kind === kind))
        context.addIssue({
          code: 'custom',
          path: ['artifacts'],
          message: `Release plan must include a ${kind} artifact.`,
        });
    if (!plan.artifacts.some((artifact) => artifact.signed))
      context.addIssue({
        code: 'custom',
        path: ['artifacts'],
        message: 'At least one artifact must be signed.',
      });
  });

export const distributionReleaseReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  releaseId: idSchema,
  version: z.string().min(1),
  sourceRevision: z.string().min(1),
  passed: z.boolean(),
  summary: z.object({
    packages: z.number().int().nonnegative(),
    artifacts: z.number().int().nonnegative(),
    smokeTests: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
  findings: z.array(findingSchema),
  reproducible: z.boolean(),
  provenanceComplete: z.boolean(),
  reportHash: hashSchema,
});

export type OperationsDiagnosticsRequest = z.infer<typeof operationsDiagnosticsRequestSchema>;
export type OperationsDiagnosticsReport = z.infer<typeof operationsDiagnosticsReportSchema>;
export type DistributionReleasePlan = z.infer<typeof distributionReleasePlanSchema>;
export type DistributionReleaseReport = z.infer<typeof distributionReleaseReportSchema>;
