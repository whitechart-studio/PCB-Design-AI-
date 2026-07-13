import { z } from 'zod';

const positive = z.number().finite().positive();
const nonnegative = z.number().finite().nonnegative();

export const manufacturingDrcProfileSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    name: z.string().min(1),
    failOn: z.enum(['error', 'warning', 'never']).default('error'),
    limits: z.object({
      minimumTrackWidthMm: positive,
      minimumDrillMm: positive,
      maximumDrillMm: positive,
      minimumAnnularRingMm: nonnegative,
      minimumEdgeClearanceMm: nonnegative,
      minimumMaskSliverMm: nonnegative,
      minimumPasteApertureMm: nonnegative,
      minimumSilkscreenClearanceMm: nonnegative,
      minimumCourtyardClearanceMm: nonnegative,
      minimumTestPointDiameterMm: positive,
      maximumCopperImbalancePercent: nonnegative.max(100),
    }),
    requireTestAccess: z.boolean().default(true),
    waivers: z
      .array(
        z.object({
          id: z.string().min(1),
          code: z.string().min(1),
          scope: z.string().min(1),
          justification: z.string().min(10),
          approvedBy: z.string().min(1),
          expiresOn: z.string().date().optional(),
        }),
      )
      .default([]),
  })
  .superRefine((profile, context) => {
    if (profile.limits.minimumDrillMm > profile.limits.maximumDrillMm)
      context.addIssue({
        code: 'custom',
        path: ['limits'],
        message: 'Minimum drill exceeds maximum drill.',
      });
    const duplicate = profile.waivers.find(
      (item, index) => profile.waivers.findIndex((candidate) => candidate.id === item.id) !== index,
    );
    if (duplicate)
      context.addIssue({
        code: 'custom',
        path: ['waivers'],
        message: `Duplicate waiver id: ${duplicate.id}.`,
      });
  });

export const manufacturingDrcReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string(),
  sourceHash: z.string(),
  profile: z.string(),
  passed: z.boolean(),
  assumptions: z.array(z.string()),
  counts: z.object({
    total: z.number().int(),
    error: z.number().int(),
    warning: z.number().int(),
    waived: z.number().int(),
  }),
  findings: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      severity: z.enum(['warning', 'error']),
      category: z.enum(['electrical', 'fabrication', 'assembly', 'mechanical']),
      message: z.string(),
      scope: z.string(),
      measured: z
        .object({ value: z.number(), unit: z.enum(['mm', 'percent', 'count']) })
        .optional(),
      limit: z.object({ value: z.number(), unit: z.enum(['mm', 'percent', 'count']) }).optional(),
      remediation: z.string(),
      waiver: z
        .object({
          id: z.string(),
          justification: z.string(),
          approvedBy: z.string(),
          expiresOn: z.string().optional(),
        })
        .optional(),
    }),
  ),
});

export type ManufacturingDrcProfile = z.infer<typeof manufacturingDrcProfileSchema>;
export type ManufacturingDrcReport = z.infer<typeof manufacturingDrcReportSchema>;
