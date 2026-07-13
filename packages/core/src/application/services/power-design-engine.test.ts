import { describe, expect, it } from 'vitest';
import { PcbError } from '../../domain/errors.js';
import { PowerDesignEngine } from './power-design-engine.js';

describe('PowerDesignEngine', () => {
  it('calculates deterministic buck-regulator first-pass values', () => {
    const result = new PowerDesignEngine().sizeBuckRegulator({
      sourceIds: ['source:ti-buck-datasheet', 'equation:power:buck:v1'],
      vinMin: '12V',
      vinMax: '24V',
      vout: '5V',
      iout: '2A',
      frequency: '1MHz',
      rippleCurrent: '30%',
      rippleVoltage: '50mV',
      feedbackReference: '0.8V',
    });

    expect(result.equationSetId).toBe('equation:power:buck:v1');
    expect(result.inductor.display).toBe('6.597uH');
    expect(result.peakInductorCurrent.display).toBe('2.3A');
    expect(result.feedbackTop.display).toBe('525kOhm');
    expect(result.findings).toEqual([]);
  });

  it('rejects unit mistakes and reports invalid buck topology inputs', () => {
    const engine = new PowerDesignEngine();
    expect(() =>
      engine.sizeBuckRegulator({
        sourceIds: ['source:ti-buck-datasheet'],
        vinMin: '12A',
        vout: '5V',
        iout: '2A',
      }),
    ).toThrow(PcbError);

    const result = engine.sizeBuckRegulator({
      sourceIds: ['source:ti-buck-datasheet'],
      vinMin: '3.3V',
      vout: '5V',
      iout: '1A',
    });
    expect(result.findings).toMatchObject([{ code: 'POWER_BUCK_VIN_NOT_ABOVE_VOUT' }]);
  });
});
