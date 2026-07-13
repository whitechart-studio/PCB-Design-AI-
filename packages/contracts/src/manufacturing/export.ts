import { z } from 'zod';

export const manufacturingArtifactKindSchema = z.enum([
  'gerber',
  'drill',
  'fabrication-pdf',
  'assembly-svg',
  'step',
  'schematic-pdf',
  'bom',
  'placement',
  'stackup-notes',
  'impedance-notes',
  'test-points',
]);

export const manufacturingExportPolicySchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    name: z.string().min(1),
    requiredArtifacts: z.array(manufacturingArtifactKindSchema).min(1),
    gerber: z.object({
      layers: z.array(z.string().min(1)).min(1),
      useProtelExtensions: z.boolean().default(false),
    }),
    drill: z.object({
      units: z.literal('mm'),
      zeroSuppression: z.literal('decimal'),
    }),
    placement: z.object({
      rotationConvention: z.literal('counter-clockwise-degrees-viewed-from-top'),
    }),
    procurement: z
      .array(
        z.object({
          reference: z.string().min(1),
          manufacturer: z.string().min(1).optional(),
          manufacturerPartNumber: z.string().min(1).optional(),
          dnp: z.boolean().default(false),
          variants: z.array(z.string().min(1)).default([]),
        }),
      )
      .default([]),
    failOnMissingProcurement: z.boolean().default(true),
  })
  .superRefine((policy, context) => {
    for (const [path, values] of [
      [['requiredArtifacts'], policy.requiredArtifacts],
      [['gerber', 'layers'], policy.gerber.layers],
      [['procurement'], policy.procurement.map((item) => item.reference)],
    ] as const) {
      const duplicate = firstDuplicate(values);
      if (duplicate)
        context.addIssue({
          code: 'custom',
          path: [...path],
          message: `Duplicate entry: ${duplicate}.`,
        });
    }
  });

function firstDuplicate(values: readonly string[]): string | undefined {
  return values.find((value, index) => values.indexOf(value) !== index);
}

export const manufacturingArtifactSchema = z.object({
  kind: manufacturingArtifactKindSchema,
  path: z.string(),
  sha256: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  bytes: z.number().int().positive(),
  mediaType: z.string(),
  validator: z.string(),
});

export const manufacturingExportManifestSchema = z.object({
  schemaVersion: z.literal('1.0'),
  policy: z.string(),
  source: z.object({
    boardPath: z.string(),
    boardHash: z.string(),
    schematicPath: z.string().optional(),
    schematicHash: z
      .string()
      .regex(/^sha256:[a-f0-9]{64}$/)
      .optional(),
  }),
  tool: z.object({ name: z.literal('kicad-cli'), version: z.string().min(1) }),
  settings: z.object({
    units: z.literal('mm'),
    zeroSuppression: z.literal('decimal'),
    gerberLayers: z.array(z.string()),
    volatileMetadata: z.literal('canonical-epoch'),
  }),
  outputDirectory: z.string(),
  artifacts: z.array(manufacturingArtifactSchema),
  findings: z.array(
    z.object({
      code: z.string(),
      severity: z.enum(['warning', 'error']),
      message: z.string(),
      reference: z.string().optional(),
      remediation: z.string(),
    }),
  ),
  passed: z.boolean(),
  manifestHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});

export type ManufacturingArtifactKind = z.infer<typeof manufacturingArtifactKindSchema>;
export type ManufacturingExportPolicy = z.infer<typeof manufacturingExportPolicySchema>;
export type ManufacturingExportManifest = z.infer<typeof manufacturingExportManifestSchema>;
