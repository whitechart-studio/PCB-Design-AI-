import { z } from 'zod';

const finite = z.number().finite();
const positive = finite.positive();
const nonnegative = finite.nonnegative();
const volume = z.object({
  id: z.string().min(1),
  min: z.object({ x: finite, y: finite, z: finite }),
  max: z.object({ x: finite, y: finite, z: finite }),
});

export const mechanicalReviewProfileSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    name: z.string().min(1),
    enclosure: z.object({
      interior: volume.omit({ id: true }),
      wallClearanceMm: nonnegative,
      keepoutVolumes: z.array(volume).default([]),
      cableAccessVolumes: z.array(volume).default([]),
      mountingHoles: z
        .array(
          z.object({
            id: z.string().min(1),
            xMm: finite,
            yMm: finite,
            diameterMm: positive,
            toleranceMm: nonnegative,
          }),
        )
        .default([]),
    }),
    componentBodies: z.array(
      z.object({
        reference: z.string().min(1),
        widthMm: positive,
        depthMm: positive,
        heightMm: positive,
        clearanceMm: nonnegative,
        offsetMm: z.object({ x: finite, y: finite, z: finite }).default({ x: 0, y: 0, z: 0 }),
        connector: z.boolean().default(false),
      }),
    ),
    requireModels: z.boolean().default(true),
    renders: z.object({
      width: z.number().int().min(320).max(1280),
      height: z.number().int().min(240).max(1024),
      quality: z.literal('basic'),
      preset: z.string().min(1),
      views: z
        .array(
          z.object({
            id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
            side: z.enum(['top', 'bottom', 'left', 'right', 'front', 'back']),
            background: z.enum(['transparent', 'opaque']),
            perspective: z.literal(false),
            rotate: z.string().regex(/^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/),
            zoom: positive,
            pan: z
              .string()
              .regex(/^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/)
              .default('0,0,0'),
          }),
        )
        .min(4),
    }),
  })
  .superRefine((profile, context) => {
    for (const [path, values] of [
      [['componentBodies'], profile.componentBodies.map((item) => item.reference)],
      [['renders', 'views'], profile.renders.views.map((item) => item.id)],
    ] as const) {
      const duplicate = values.find((value, index) => values.indexOf(value) !== index);
      if (duplicate)
        context.addIssue({
          code: 'custom',
          path: [...path],
          message: `Duplicate entry: ${duplicate}.`,
        });
    }
    for (const [path, box] of [
      [['enclosure', 'interior'], profile.enclosure.interior],
      ...profile.enclosure.keepoutVolumes.map(
        (item, index) => [[`keepoutVolumes`, index], item] as const,
      ),
      ...profile.enclosure.cableAccessVolumes.map(
        (item, index) => [[`cableAccessVolumes`, index], item] as const,
      ),
    ] as const)
      if (box.min.x >= box.max.x || box.min.y >= box.max.y || box.min.z >= box.max.z)
        context.addIssue({
          code: 'custom',
          path: [...path],
          message: 'Volume min must be below max on every axis.',
        });
  });

const artifact = z.discriminatedUnion('kind', [
  z.object({
    path: z.string(),
    sha256: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    bytes: z.number().int().positive(),
    kind: z.literal('render'),
    viewId: z.string().min(1),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }),
  z.object({
    path: z.string(),
    sha256: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    bytes: z.number().int().positive(),
    kind: z.literal('step'),
  }),
]);
export const mechanicalReviewReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  profile: z.string(),
  sourcePath: z.string(),
  sourceHash: z.string(),
  units: z.literal('mm'),
  assumptions: z.array(z.string()),
  modelInventory: z.array(
    z.object({
      reference: z.string(),
      models: z.array(z.string()),
      status: z.enum(['present', 'missing']),
    }),
  ),
  bodies: z.array(
    z.object({
      reference: z.string(),
      min: z.object({ x: finite, y: finite, z: finite }),
      max: z.object({ x: finite, y: finite, z: finite }),
      rotationDeg: finite,
    }),
  ),
  collisions: z.array(z.object({ left: z.string(), right: z.string(), clearanceMm: finite })),
  findings: z.array(
    z.object({
      code: z.string(),
      severity: z.enum(['warning', 'error']),
      reference: z.string().optional(),
      relatedId: z.string().optional(),
      message: z.string(),
      measuredMm: finite.optional(),
      limitMm: finite.optional(),
      remediation: z.string(),
    }),
  ),
  artifacts: z.array(artifact),
  tool: z.object({ name: z.literal('kicad-cli'), version: z.string() }),
  manifestHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  passed: z.boolean(),
});

export type MechanicalReviewProfile = z.infer<typeof mechanicalReviewProfileSchema>;
export type MechanicalReviewReport = z.infer<typeof mechanicalReviewReportSchema>;
