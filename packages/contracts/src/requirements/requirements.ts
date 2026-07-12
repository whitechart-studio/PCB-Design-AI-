import { z } from 'zod';

const unitFactors = {
  V: ['voltage', 'V', 1],
  mV: ['voltage', 'V', 1e-3],
  uV: ['voltage', 'V', 1e-6],
  A: ['current', 'A', 1],
  mA: ['current', 'A', 1e-3],
  uA: ['current', 'A', 1e-6],
  W: ['power', 'W', 1],
  mW: ['power', 'W', 1e-3],
  ohm: ['resistance', 'ohm', 1],
  kohm: ['resistance', 'ohm', 1e3],
  Mohm: ['resistance', 'ohm', 1e6],
  Hz: ['frequency', 'Hz', 1],
  kHz: ['frequency', 'Hz', 1e3],
  MHz: ['frequency', 'Hz', 1e6],
  GHz: ['frequency', 'Hz', 1e9],
  mm: ['length', 'mm', 1],
  mil: ['length', 'mm', 0.0254],
  in: ['length', 'mm', 25.4],
  C: ['temperature', 'C', 1],
} as const;

export const engineeringQuantityInputSchema = z
  .object({
    value: z.number().finite(),
    unit: z.enum(
      Object.keys(unitFactors) as [keyof typeof unitFactors, ...(keyof typeof unitFactors)[]],
    ),
  })
  .transform(({ value, unit }) => {
    const [dimension, canonicalUnit, factor] = unitFactors[unit];
    return { value: Number((value * factor).toPrecision(12)), unit: canonicalUnit, dimension };
  });

export const normalizedEngineeringQuantitySchema = z.object({
  value: z.number().finite(),
  unit: z.enum(['V', 'A', 'W', 'ohm', 'Hz', 'mm', 'C']),
  dimension: z.enum([
    'voltage',
    'current',
    'power',
    'resistance',
    'frequency',
    'length',
    'temperature',
  ]),
});

const identifierSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9._:-]+$/);
const quantity = engineeringQuantityInputSchema;
const rangeSchema = z
  .object({ minimum: quantity, maximum: quantity })
  .superRefine((range, context) => {
    if (range.minimum.dimension !== range.maximum.dimension)
      context.addIssue({
        code: 'custom',
        message: 'Range quantities must use the same dimension.',
      });
    else if (range.minimum.value > range.maximum.value)
      context.addIssue({ code: 'custom', message: 'Range minimum cannot exceed maximum.' });
  });

export const designSpecificationSchema = z
  .object({
    schemaVersion: z.literal('1.0').default('1.0'),
    id: identifierSchema,
    title: z.string().min(1).max(300),
    version: z.string().min(1).max(100),
    electrical: z
      .object({
        supplyRails: z
          .array(
            z.object({
              id: identifierSchema,
              nominal: quantity,
              tolerancePercent: z.number().min(0).max(100).default(5),
              maximumCurrent: quantity.optional(),
            }),
          )
          .default([]),
        powerBudget: quantity.optional(),
      })
      .default({ supplyRails: [] }),
    interfaces: z
      .array(
        z.object({
          id: identifierSchema,
          protocol: z.string().min(1),
          connector: z.string().min(1).optional(),
          maximumFrequency: quantity.optional(),
          notes: z.array(z.string()).default([]),
        }),
      )
      .default([]),
    environmental: z
      .object({
        operatingTemperature: rangeSchema.default({
          minimum: { value: 0, unit: 'C', dimension: 'temperature' },
          maximum: { value: 70, unit: 'C', dimension: 'temperature' },
        }),
        ingressProtection: z.string().default('none'),
      })
      .default({
        operatingTemperature: {
          minimum: { value: 0, unit: 'C', dimension: 'temperature' },
          maximum: { value: 70, unit: 'C', dimension: 'temperature' },
        },
        ingressProtection: 'none',
      }),
    mechanical: z
      .object({
        maximumWidth: quantity.optional(),
        maximumHeight: quantity.optional(),
        maximumThickness: quantity.optional(),
        mountingHoleCount: z.number().int().nonnegative().default(0),
      })
      .default({ mountingHoleCount: 0 }),
    compliance: z
      .object({
        standards: z.array(z.string().min(1)).default([]),
        productClass: z.string().default('unspecified'),
      })
      .default({ standards: [], productClass: 'unspecified' }),
    cost: z
      .object({
        currency: z.string().length(3).default('USD'),
        maximumUnitCost: z.number().nonnegative().optional(),
        targetVolume: z.number().int().positive().default(1),
      })
      .default({ currency: 'USD', targetVolume: 1 }),
    lifecycle: z
      .object({
        minimumYears: z.number().nonnegative().default(0),
        serviceability: z.enum(['none', 'module', 'component']).default('none'),
      })
      .default({ minimumYears: 0, serviceability: 'none' }),
    manufacturing: z
      .object({
        minimumTraceWidth: quantity.optional(),
        minimumClearance: quantity.optional(),
        minimumViaDrill: quantity.optional(),
        preferredLayerCount: z.number().int().positive().default(2),
      })
      .default({ preferredLayerCount: 2 }),
  })
  .superRefine((specification, context) => {
    for (const [path, value, dimension] of [
      ['electrical.powerBudget', specification.electrical.powerBudget, 'power'],
      ['mechanical.maximumWidth', specification.mechanical.maximumWidth, 'length'],
      ['mechanical.maximumHeight', specification.mechanical.maximumHeight, 'length'],
      ['mechanical.maximumThickness', specification.mechanical.maximumThickness, 'length'],
      ['manufacturing.minimumTraceWidth', specification.manufacturing.minimumTraceWidth, 'length'],
      ['manufacturing.minimumClearance', specification.manufacturing.minimumClearance, 'length'],
      ['manufacturing.minimumViaDrill', specification.manufacturing.minimumViaDrill, 'length'],
    ] as const)
      if (value && value.dimension !== dimension)
        context.addIssue({
          code: 'custom',
          path: path.split('.'),
          message: `Expected ${dimension} quantity.`,
        });
    specification.electrical.supplyRails.forEach((rail, index) => {
      if (rail.nominal.dimension !== 'voltage')
        context.addIssue({
          code: 'custom',
          path: ['electrical', 'supplyRails', index, 'nominal'],
          message: 'Expected voltage quantity.',
        });
      if (rail.maximumCurrent && rail.maximumCurrent.dimension !== 'current')
        context.addIssue({
          code: 'custom',
          path: ['electrical', 'supplyRails', index, 'maximumCurrent'],
          message: 'Expected current quantity.',
        });
    });
  });

export const policyValueSchema = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  engineeringQuantityInputSchema,
]);
export const policyProfileSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  id: identifierSchema,
  kind: z.enum(['organization', 'compliance', 'manufacturer', 'fabricator', 'assembler']),
  version: z.string().min(1),
  precedence: z.number().int().min(0).max(10000),
  title: z.string().min(1),
  settings: z
    .array(
      z.object({
        path: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]*$/),
        value: policyValueSchema,
        enforcement: z.enum(['required', 'preferred']).default('required'),
        rationale: z.string().optional(),
      }),
    )
    .default([]),
});

export const policyConflictSchema = z.object({
  path: z.string(),
  precedence: z.number().int(),
  profileIds: z.array(identifierSchema),
  values: z.array(policyValueSchema),
  severity: z.literal('error'),
  message: z.string(),
});
export const effectivePolicySchema = z.object({
  schemaVersion: z.literal('1.0'),
  status: z.enum(['resolved', 'conflicted']),
  profiles: z.array(
    z.object({ id: identifierSchema, version: z.string(), precedence: z.number().int() }),
  ),
  settings: z.record(
    z.string(),
    z.object({
      value: policyValueSchema,
      enforcement: z.enum(['required', 'preferred']),
      sourceProfileId: identifierSchema,
      sourceVersion: z.string(),
      precedence: z.number().int(),
    }),
  ),
  conflicts: z.array(policyConflictSchema),
  audit: z.array(
    z.object({
      path: z.string(),
      action: z.enum(['selected', 'overridden', 'conflict']),
      profileId: identifierSchema,
      precedence: z.number().int(),
    }),
  ),
});

export type DesignSpecification = z.infer<typeof designSpecificationSchema>;
export type PolicyProfile = z.infer<typeof policyProfileSchema>;
export type EffectivePolicy = z.infer<typeof effectivePolicySchema>;
