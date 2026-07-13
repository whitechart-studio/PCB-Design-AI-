import {
  buckRegulatorEquationInputSchema,
  buckRegulatorEquationResultSchema,
  type BuckRegulatorEquationInput,
  type BuckRegulatorEquationResult,
  type EngineeringValue,
  type PowerDesignFinding,
} from '@pcb/contracts';
import { PcbError } from '../../domain/errors.js';

export type BuckRegulatorDraftOptions = {
  sourceIds: string[];
  vinMin: string;
  vinMax?: string;
  vout: string;
  iout: string;
  frequency?: string;
  rippleCurrent?: string;
  rippleVoltage?: string;
  feedbackReference?: string;
  feedbackBottom?: string;
  efficiency?: string;
  thermalResistance?: string;
  ambientTemperature?: string;
  maxJunctionTemperature?: string;
};

const DEFAULT_FREQUENCY_HZ = 1_000_000;
const DEFAULT_RIPPLE_CURRENT_RATIO = 0.3;
const DEFAULT_RIPPLE_VOLTAGE_V = 0.05;
const DEFAULT_FEEDBACK_REFERENCE_V = 0.8;
const DEFAULT_FEEDBACK_BOTTOM_OHMS = 100_000;

export class PowerDesignEngine {
  sizeBuckRegulator(options: BuckRegulatorDraftOptions): BuckRegulatorEquationResult {
    const vinMinV = parseUnit(options.vinMin, 'V');
    const vinMaxV = parseUnit(options.vinMax ?? options.vinMin, 'V');
    const voutV = parseUnit(options.vout, 'V');
    const ioutA = parseUnit(options.iout, 'A');
    const switchingFrequencyHz = options.frequency
      ? parseUnit(options.frequency, 'Hz')
      : DEFAULT_FREQUENCY_HZ;
    const rippleCurrentRatio = options.rippleCurrent
      ? parsePercentOrRatio(options.rippleCurrent)
      : DEFAULT_RIPPLE_CURRENT_RATIO;
    const rippleVoltageV = options.rippleVoltage
      ? parseUnit(options.rippleVoltage, 'V')
      : DEFAULT_RIPPLE_VOLTAGE_V;
    const feedbackReferenceV = options.feedbackReference
      ? parseUnit(options.feedbackReference, 'V')
      : DEFAULT_FEEDBACK_REFERENCE_V;
    const feedbackBottomOhms = options.feedbackBottom
      ? parseUnit(options.feedbackBottom, 'Ohm')
      : DEFAULT_FEEDBACK_BOTTOM_OHMS;
    const efficiency = options.efficiency ? parsePercentOrRatio(options.efficiency) : 0.9;
    const thermalResistanceCaPerW = options.thermalResistance
      ? parseUnit(options.thermalResistance, 'C/W')
      : 50;
    const ambientTemperatureC = options.ambientTemperature
      ? parseUnit(options.ambientTemperature, 'C')
      : 25;
    const maxJunctionTemperatureC = options.maxJunctionTemperature
      ? parseUnit(options.maxJunctionTemperature, 'C')
      : 125;

    const input = buckRegulatorEquationInputSchema.parse({
      schemaVersion: '1.0',
      equationSetId: 'equation:power:buck:v1',
      sourceIds: options.sourceIds,
      vinMinV,
      vinMaxV,
      voutV,
      ioutA,
      switchingFrequencyHz,
      rippleCurrentRatio,
      rippleVoltageV,
      feedbackReferenceV,
      feedbackBottomOhms,
      efficiency,
      thermalResistanceCaPerW,
      ambientTemperatureC,
      maxJunctionTemperatureC,
    });
    return calculateBuck(input);
  }
}

export function calculateBuck(input: BuckRegulatorEquationInput): BuckRegulatorEquationResult {
  const findings: PowerDesignFinding[] = [];
  if (input.vinMinV <= input.voutV)
    findings.push({
      code: 'POWER_BUCK_VIN_NOT_ABOVE_VOUT',
      severity: 'error',
      message: 'Buck regulator input voltage must stay above the requested output voltage.',
      remediation: 'Raise vinMinV, lower voutV, or choose a buck-boost/topology-aware pattern.',
      sourceIds: input.sourceIds,
    });
  if (input.voutV <= input.feedbackReferenceV)
    findings.push({
      code: 'POWER_FB_REFERENCE_EXCEEDS_OUTPUT',
      severity: 'error',
      message: 'Feedback reference voltage must be below output voltage for a divider.',
      remediation: 'Use a lower feedbackReferenceV or a fixed-output regulator pattern.',
      sourceIds: input.sourceIds,
    });

  const rippleCurrentA = input.ioutA * input.rippleCurrentRatio;
  const dutyCycle = input.voutV / input.vinMaxV;
  const inductorH =
    (input.voutV * (input.vinMaxV - input.voutV)) /
    (input.vinMaxV * input.switchingFrequencyHz * rippleCurrentA);
  const peakInductorCurrentA = input.ioutA + rippleCurrentA / 2;
  const outputCapacitanceF =
    rippleCurrentA / (8 * input.switchingFrequencyHz * input.rippleVoltageV);
  const feedbackTopOhms = input.feedbackBottomOhms * (input.voutV / input.feedbackReferenceV - 1);
  const outputPowerW = input.voutV * input.ioutA;
  const estimatedLossW = outputPowerW * (1 / input.efficiency - 1);
  const estimatedJunctionTemperatureC =
    input.ambientTemperatureC + estimatedLossW * input.thermalResistanceCaPerW;

  if (input.rippleCurrentRatio < 0.2 || input.rippleCurrentRatio > 0.5)
    findings.push({
      code: 'POWER_RIPPLE_CURRENT_OUTSIDE_TYPICAL_RANGE',
      severity: 'warning',
      message: 'Buck inductor ripple current is outside the typical 20% to 50% first-pass range.',
      remediation: 'Review the selected inductor value against transient response and losses.',
      sourceIds: input.sourceIds,
    });
  if (estimatedJunctionTemperatureC > input.maxJunctionTemperatureC)
    findings.push({
      code: 'POWER_THERMAL_MARGIN_EXCEEDED',
      severity: 'error',
      message: 'Estimated junction temperature exceeds the configured limit.',
      remediation:
        'Improve efficiency, reduce current, improve thermal resistance, or choose another regulator.',
      sourceIds: input.sourceIds,
    });

  return buckRegulatorEquationResultSchema.parse({
    schemaVersion: '1.0',
    equationSetId: input.equationSetId,
    sourceIds: input.sourceIds,
    assumptions: [
      'Continuous-conduction first-pass buck sizing.',
      'Idealized ripple equations before vendor compensation checks.',
      'Thermal estimate uses output power and efficiency only.',
    ],
    dutyCycle: round(dutyCycle, 6),
    inductor: value(inductorH, 'H'),
    rippleCurrent: value(rippleCurrentA, 'A'),
    peakInductorCurrent: value(peakInductorCurrentA, 'A'),
    outputCapacitance: value(outputCapacitanceF, 'F'),
    feedbackTop: value(feedbackTopOhms, 'Ohm'),
    feedbackBottom: value(input.feedbackBottomOhms, 'Ohm'),
    estimatedLoss: value(estimatedLossW, 'W'),
    estimatedJunctionTemperature: value(estimatedJunctionTemperatureC, 'C'),
    findings,
  });
}

export function parseUnit(
  input: string,
  expectedUnit: 'V' | 'A' | 'Hz' | 'Ohm' | 'C' | 'C/W',
): number {
  const match = input.trim().match(/^([0-9]+(?:\.[0-9]+)?)\s*([a-zA-Z/%Ω]+)$/);
  if (!match)
    throw new PcbError(
      'INVALID_REQUEST',
      `Value ${input} must include a numeric value and ${expectedUnit} unit.`,
      'Use values like 24V, 2A, 1MHz, 100kOhm, or 50C/W.',
    );
  const magnitude = Number(match[1]);
  const unit = normalizeUnit(match[2]!);
  const scale = unitScale(unit, expectedUnit);
  return magnitude * scale;
}

function parsePercentOrRatio(input: string): number {
  const value = input.trim();
  if (value.endsWith('%')) return Number(value.slice(0, -1)) / 100;
  return Number(value);
}

function normalizeUnit(unit: string): string {
  return unit.replace('Ω', 'Ohm').toLowerCase();
}

function unitScale(unit: string, expectedUnit: 'V' | 'A' | 'Hz' | 'Ohm' | 'C' | 'C/W'): number {
  const scales: Record<string, Record<string, number>> = {
    V: { v: 1, mv: 1e-3 },
    A: { a: 1, ma: 1e-3 },
    Hz: { hz: 1, khz: 1e3, mhz: 1e6 },
    Ohm: { ohm: 1, kohm: 1e3, mohm: 1e6 },
    C: { c: 1 },
    'C/W': { 'c/w': 1 },
  };
  const scale = scales[expectedUnit]?.[unit];
  if (!scale)
    throw new PcbError(
      'INVALID_REQUEST',
      `Unit ${unit} is not compatible with ${expectedUnit}.`,
      `Use a ${expectedUnit} value with an explicit supported prefix.`,
    );
  return scale;
}

function value(raw: number, unit: EngineeringValue['unit']): EngineeringValue {
  return { value: round(raw, 12), unit, display: formatEngineering(raw, unit) };
}

function formatEngineering(raw: number, unit: string): string {
  const prefixes = [
    { threshold: 1e6, suffix: 'M', scale: 1e6 },
    { threshold: 1e3, suffix: 'k', scale: 1e3 },
    { threshold: 1, suffix: '', scale: 1 },
    { threshold: 1e-3, suffix: 'm', scale: 1e-3 },
    { threshold: 1e-6, suffix: 'u', scale: 1e-6 },
    { threshold: 1e-9, suffix: 'n', scale: 1e-9 },
  ];
  const prefix = prefixes.find(({ threshold }) => Math.abs(raw) >= threshold) ?? prefixes.at(-1)!;
  return `${round(raw / prefix.scale, 3)}${prefix.suffix}${unit}`;
}

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
