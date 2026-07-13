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

export const qualityFixtureMatrixSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    sourceRevision: z.string().min(1),
    docker: z.object({
      image: z.string().min(1),
      composeFile: z.string().min(1),
      reproducible: z.literal(true),
    }),
    fixtures: z
      .array(
        z.object({
          id: idSchema,
          kicadVersion: z.string().min(1),
          platform: z.enum(['native', 'container', 'any']),
          kind: z.enum(['schematic', 'board', 'library', 'report', 'project']),
          path: z.string().min(1),
          expectation: z.enum(['valid', 'defective']),
          license: z.object({
            spdx: z.string().min(1),
            source: z.string().min(1),
            reviewedBy: z.string().min(1),
          }),
          regeneration: z.object({
            command: z.string().min(1),
            requiresReview: z.literal(true),
          }),
          driftChecks: z.array(z.string().min(1)).min(1),
        }),
      )
      .min(1),
  })
  .superRefine((matrix, context) => {
    const duplicate = matrix.fixtures
      .map((fixture) => fixture.id)
      .find((id, index, ids) => ids.indexOf(id) !== index);
    if (duplicate)
      context.addIssue({
        code: 'custom',
        path: ['fixtures'],
        message: `Duplicate fixture id: ${duplicate}.`,
      });
    if (!matrix.docker.image.includes('@sha256:'))
      context.addIssue({
        code: 'custom',
        path: ['docker', 'image'],
        message: 'Docker image must be pinned by digest.',
      });
  });

export const referenceDesignManifestSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    name: z.string().min(1),
    sourceRevision: z.string().min(1),
    specificationPath: z.string().min(1),
    manualFileSurgery: z.literal(false),
    stages: z
      .array(
        z.object({
          id: idSchema,
          command: z.string().min(1),
          evidencePath: z.string().min(1),
        }),
      )
      .min(1),
    finalPackagePath: z.string().min(1),
    traceabilityReportPath: z.string().min(1),
  })
  .superRefine((manifest, context) => {
    const required = [
      'specification',
      'knowledge',
      'schematic',
      'erc',
      'layout',
      'drc',
      'mechanical',
      'manufacturing',
    ];
    const missing = required.filter((id) => !manifest.stages.some((stage) => stage.id === id));
    for (const id of missing)
      context.addIssue({
        code: 'custom',
        path: ['stages'],
        message: `Reference workflow is missing stage: ${id}.`,
      });
  });

export const performanceBudgetSuiteSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourceRevision: z.string().min(1),
  environment: z.object({
    node: z.string().min(1),
    platform: z.string().min(1),
    fixtureScale: z.enum(['small', 'medium', 'large']),
    fixturePath: z.string().min(1),
  }),
  budgets: z
    .array(
      z.object({
        id: idSchema,
        operation: z.enum([
          'startup',
          'parse-schematic',
          'parse-board',
          'mcp-payload',
          'manufacturing-export',
          'cancellation',
        ]),
        maxDurationMs: z.number().int().positive(),
        maxMemoryMb: z.number().int().positive(),
      }),
    )
    .min(1),
  latestResults: z
    .array(
      z.object({
        budgetId: idSchema,
        durationMs: z.number().int().nonnegative(),
        memoryMb: z.number().int().nonnegative(),
        cancelledWithinMs: z.number().int().nonnegative().optional(),
      }),
    )
    .min(1),
});

export const qualityGateReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  gate: z.enum(['fixture-matrix', 'reference-design', 'performance-budgets']),
  sourceRevision: z.string().min(1),
  passed: z.boolean(),
  summary: z.object({
    checked: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
  findings: z.array(findingSchema),
  reportHash: hashSchema,
});

export type QualityFixtureMatrix = z.infer<typeof qualityFixtureMatrixSchema>;
export type ReferenceDesignManifest = z.infer<typeof referenceDesignManifestSchema>;
export type PerformanceBudgetSuite = z.infer<typeof performanceBudgetSuiteSchema>;
export type QualityGateReport = z.infer<typeof qualityGateReportSchema>;
