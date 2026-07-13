import { z } from 'zod';

const hashSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const toolNameSchema = z.string().regex(/^[a-z0-9][a-z0-9_]{0,127}$/);

export const lifecycleStageIdSchema = z.enum([
  'requirements',
  'architecture',
  'knowledge',
  'libraries',
  'components',
  'schematic',
  'erc',
  'connectivity',
  'board',
  'placement',
  'routing',
  'drc',
  'mechanical',
  'manufacturing',
  'editing',
  'quality',
  'security',
  'operations',
  'distribution',
  'mcp',
]);

const evidencePathSchema = z.object({
  path: z.string().min(1),
  purpose: z.string().min(1),
});

const safetyControlSchema = z.enum([
  'preview',
  'approval',
  'atomic-apply',
  'validation',
  'audit',
  'rollback',
]);

export const lifecycleReadinessManifestSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    sourceRevision: z.string().min(1),
    referenceDesignPath: z.string().min(1),
    fixtureMatrixPath: z.string().min(1),
    performanceBudgetsPath: z.string().min(1),
    securityHardeningPath: z.string().min(1),
    distributionReleasePlanPath: z.string().min(1),
    handbookPath: z.string().min(1),
    manualFileSurgery: z.literal(false),
    completionCriteria: z.object({
      cliLifecycleAvailable: z.literal(true),
      mcpSafeOperationsAvailable: z.literal(true),
      realKiCadFixturesPass: z.literal(true),
      referenceDesignComplete: z.literal(true),
      documentationComplete: z.literal(true),
      releaseMatrixPassed: z.literal(true),
    }),
    releaseMatrix: z
      .array(
        z.object({
          id: idSchema,
          platform: z.string().min(1),
          node: z.string().min(1),
          kicad: z.string().min(1),
          status: z.literal('passed'),
          evidencePath: z.string().min(1),
        }),
      )
      .min(1),
    stages: z
      .array(
        z.object({
          id: lifecycleStageIdSchema,
          title: z.string().min(1),
          effect: z.enum(['read-only', 'workspace-write', 'session-state']),
          cliCommands: z.array(z.string().startsWith('pcb ')).min(1),
          mcpTools: z.array(toolNameSchema).min(1),
          evidence: z.array(evidencePathSchema).min(1),
          safetyControls: z.array(safetyControlSchema).optional(),
        }),
      )
      .min(1),
  })
  .superRefine((manifest, context) => {
    const duplicate = manifest.stages
      .map((stage) => stage.id)
      .find((id, index, ids) => ids.indexOf(id) !== index);
    if (duplicate)
      context.addIssue({
        code: 'custom',
        path: ['stages'],
        message: `Duplicate lifecycle stage id: ${duplicate}.`,
      });
    for (const required of lifecycleStageIdSchema.options) {
      if (!manifest.stages.some((stage) => stage.id === required))
        context.addIssue({
          code: 'custom',
          path: ['stages'],
          message: `Lifecycle manifest is missing stage: ${required}.`,
        });
    }
    for (const [index, stage] of manifest.stages.entries()) {
      if (stage.effect !== 'workspace-write') continue;
      const controls = new Set(stage.safetyControls ?? []);
      for (const control of safetyControlSchema.options)
        if (!controls.has(control))
          context.addIssue({
            code: 'custom',
            path: ['stages', index, 'safetyControls'],
            message: `Workspace-write stage ${stage.id} is missing safety control: ${control}.`,
          });
    }
  });

const lifecycleFindingSchema = z.object({
  code: z.string().min(1),
  severity: z.enum(['warning', 'error']),
  message: z.string().min(1),
  reference: z.string().min(1).optional(),
  remediation: z.string().min(1),
});

export const lifecycleReadinessReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourceRevision: z.string().min(1),
  passed: z.boolean(),
  summary: z.object({
    stagesChecked: z.number().int().nonnegative(),
    cliCommandsChecked: z.number().int().nonnegative(),
    mcpToolsChecked: z.number().int().nonnegative(),
    evidencePathsChecked: z.number().int().nonnegative(),
    releaseTargetsChecked: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
  findings: z.array(lifecycleFindingSchema),
  stageCoverage: z.array(
    z.object({
      id: lifecycleStageIdSchema,
      cliCommands: z.array(z.string()),
      mcpTools: z.array(z.string()),
      effect: z.enum(['read-only', 'workspace-write', 'session-state']),
    }),
  ),
  reportHash: hashSchema,
});

export type LifecycleStageId = z.infer<typeof lifecycleStageIdSchema>;
export type LifecycleReadinessManifest = z.infer<typeof lifecycleReadinessManifestSchema>;
export type LifecycleReadinessReport = z.infer<typeof lifecycleReadinessReportSchema>;
