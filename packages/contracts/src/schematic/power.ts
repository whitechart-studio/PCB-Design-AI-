import { z } from 'zod';

const id = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9._:/-]+$/);

export const powerDesignFindingSchema = z.object({
  code: id,
  severity: z.enum(['info', 'warning', 'error']),
  message: z.string().min(1),
  remediation: z.string().min(1),
  sourceIds: z.array(id).default([]),
});

export const buckRegulatorEquationInputSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  equationSetId: id.default('equation:power:buck:v1'),
  sourceIds: z.array(id).min(1),
  vinMinV: z.number().positive(),
  vinMaxV: z.number().positive(),
  voutV: z.number().positive(),
  ioutA: z.number().positive(),
  switchingFrequencyHz: z.number().positive(),
  rippleCurrentRatio: z.number().positive().max(1),
  rippleVoltageV: z.number().positive(),
  feedbackReferenceV: z.number().positive(),
  feedbackBottomOhms: z.number().positive().default(100_000),
  efficiency: z.number().positive().max(1).default(0.9),
  thermalResistanceCaPerW: z.number().positive().default(50),
  ambientTemperatureC: z.number().default(25),
  maxJunctionTemperatureC: z.number().positive().default(125),
});

export const engineeringValueSchema = z.object({
  value: z.number(),
  unit: z.string().min(1),
  display: z.string().min(1),
});

export const buckRegulatorEquationResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  equationSetId: id,
  sourceIds: z.array(id).min(1),
  assumptions: z.array(z.string().min(1)),
  dutyCycle: z.number(),
  inductor: engineeringValueSchema,
  rippleCurrent: engineeringValueSchema,
  peakInductorCurrent: engineeringValueSchema,
  outputCapacitance: engineeringValueSchema,
  feedbackTop: engineeringValueSchema,
  feedbackBottom: engineeringValueSchema,
  estimatedLoss: engineeringValueSchema,
  estimatedJunctionTemperature: engineeringValueSchema,
  findings: z.array(powerDesignFindingSchema),
});

export type PowerDesignFinding = z.infer<typeof powerDesignFindingSchema>;
export type BuckRegulatorEquationInput = z.infer<typeof buckRegulatorEquationInputSchema>;
export type EngineeringValue = z.infer<typeof engineeringValueSchema>;
export type BuckRegulatorEquationResult = z.infer<typeof buckRegulatorEquationResultSchema>;
