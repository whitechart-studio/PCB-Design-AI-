import { z } from 'zod';

const id = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-zA-Z0-9._:-]+$/);
const positive = z.number().finite().positive();
const nonnegative = z.number().finite().nonnegative();

const widthSchema = z
  .object({ minimumMm: positive, preferredMm: positive.optional(), maximumMm: positive.optional() })
  .superRefine((value, context) => {
    if (value.maximumMm !== undefined && value.minimumMm > value.maximumMm)
      context.addIssue({ code: 'custom', message: 'minimumMm cannot exceed maximumMm.' });
    if (
      value.preferredMm !== undefined &&
      (value.preferredMm < value.minimumMm ||
        (value.maximumMm !== undefined && value.preferredMm > value.maximumMm))
    )
      context.addIssue({ code: 'custom', message: 'preferredMm must be inside the width range.' });
  });
const lengthSchema = z
  .object({ minimumMm: nonnegative.optional(), maximumMm: positive.optional() })
  .superRefine((value, context) => {
    if (
      value.minimumMm !== undefined &&
      value.maximumMm !== undefined &&
      value.minimumMm > value.maximumMm
    )
      context.addIssue({ code: 'custom', message: 'Minimum length cannot exceed maximum length.' });
  });

export const routingConstraintDocumentSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    id,
    fabrication: z.object({
      minimumTrackWidthMm: positive,
      minimumClearanceMm: nonnegative,
      minimumViaDrillMm: positive,
      minimumAnnularRingMm: positive,
      maximumViaDrillMm: positive.optional(),
    }),
    netMetadata: z
      .array(
        z.object({
          net: z.string().min(1),
          signalType: z.enum([
            'power',
            'ground',
            'analog',
            'digital',
            'clock',
            'differential',
            'rf',
          ]),
          voltageV: nonnegative,
          currentA: nonnegative,
        }),
      )
      .default([]),
    rules: z
      .array(
        z
          .object({
            id,
            sourcePolicyId: id,
            priority: z.number().int().min(0).max(10000),
            selector: z.object({
              nets: z.array(z.string().min(1)).default([]),
              netPattern: z.string().min(1).optional(),
              signalTypes: z
                .array(
                  z.enum(['power', 'ground', 'analog', 'digital', 'clock', 'differential', 'rf']),
                )
                .default([]),
            }),
            width: widthSchema.optional(),
            clearanceMm: nonnegative.optional(),
            maximumCurrentA: positive.optional(),
            impedance: z
              .object({ targetOhms: positive, tolerancePercent: nonnegative.max(100) })
              .optional(),
            differentialPair: z
              .object({
                partnerNet: z.string().min(1),
                targetOhms: positive,
                tolerancePercent: nonnegative.max(100),
                preferredGapMm: positive,
                maximumSkewMm: nonnegative,
              })
              .optional(),
            length: lengthSchema.optional(),
            viaLimits: z
              .object({
                maximumCount: z.number().int().nonnegative(),
                minimumDrillMm: positive,
                maximumDrillMm: positive,
                minimumAnnularRingMm: positive,
              })
              .superRefine((value, context) => {
                if (value.minimumDrillMm > value.maximumDrillMm)
                  context.addIssue({
                    code: 'custom',
                    message: 'Minimum via drill exceeds maximum.',
                  });
              })
              .optional(),
            topology: z.enum(['point-to-point', 'daisy-chain', 'star', 'multidrop']).optional(),
            returnPath: z
              .object({
                referenceNets: z.array(z.string().min(1)).min(1),
                maximumDiscontinuityMm: nonnegative,
              })
              .optional(),
            allowedLayers: z.array(z.string().min(1)).default([]),
            forbiddenLayers: z.array(z.string().min(1)).default([]),
            rationale: z.string().min(10),
          })
          .superRefine((rule, context) => {
            if (
              rule.selector.nets.length === 0 &&
              !rule.selector.netPattern &&
              rule.selector.signalTypes.length === 0
            )
              context.addIssue({
                code: 'custom',
                path: ['selector'],
                message: 'A selector is required.',
              });
            const overlap = rule.allowedLayers.filter((layer) =>
              rule.forbiddenLayers.includes(layer),
            );
            if (overlap.length)
              context.addIssue({
                code: 'custom',
                path: ['allowedLayers'],
                message: `Layers cannot be both allowed and forbidden: ${overlap.join(', ')}.`,
              });
          }),
      )
      .min(1),
  })
  .superRefine((document, context) => {
    for (const [path, values] of [
      ['netMetadata', document.netMetadata.map((item) => item.net)],
      ['rules', document.rules.map((item) => item.id)],
    ] as const) {
      const duplicate = values.find((value, index) => values.indexOf(value) !== index);
      if (duplicate)
        context.addIssue({
          code: 'custom',
          path: [path],
          message: `Duplicate ${path === 'rules' ? 'rule id' : 'net metadata'}: ${duplicate}.`,
        });
    }
  });

const finding = z.object({
  code: id,
  severity: z.enum(['warning', 'error']),
  message: z.string(),
  net: z.string().optional(),
  ruleIds: z.array(id),
  remediation: z.string(),
});
export const routingRuleSynthesisSchema = z.object({
  schemaVersion: z.literal('1.0'),
  documentId: id,
  boardSourcePath: z.string(),
  boardSourceHash: z.string(),
  valid: z.boolean(),
  effectiveNets: z.array(
    z.object({
      net: z.string(),
      matchedRuleIds: z.array(id),
      constraints: z.record(z.string(), z.unknown()),
      audit: z.array(
        z.object({
          path: z.string(),
          action: z.enum(['selected', 'overridden', 'conflict']),
          ruleId: id,
          sourcePolicyId: id,
          priority: z.number().int(),
          value: z.unknown(),
        }),
      ),
    }),
  ),
  netClasses: z.array(
    z.object({
      name: z.string(),
      nets: z.array(z.string()),
      trackWidthMm: positive.optional(),
      clearanceMm: nonnegative.optional(),
      viaSizeMm: positive.optional(),
      viaDrillMm: positive.optional(),
      impedanceOhms: positive.optional(),
    }),
  ),
  kicadRules: z.string(),
  findings: z.array(finding),
});

export type RoutingConstraintDocument = z.infer<typeof routingConstraintDocumentSchema>;
export type RoutingRuleSynthesis = z.infer<typeof routingRuleSynthesisSchema>;
