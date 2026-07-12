import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  designSpecificationSchema,
  engineeringQuantityInputSchema,
  policyProfileSchema,
} from './requirements.js';

describe('requirements contracts', () => {
  it('normalizes engineering units into canonical values', () => {
    expect(engineeringQuantityInputSchema.parse({ value: 6, unit: 'mil' })).toEqual({
      value: 0.1524,
      unit: 'mm',
      dimension: 'length',
    });
    expect(engineeringQuantityInputSchema.parse({ value: 3300, unit: 'mV' })).toEqual({
      value: 3.3,
      unit: 'V',
      dimension: 'voltage',
    });
  });

  it('makes omitted specification defaults explicit', () => {
    const result = designSpecificationSchema.parse({
      id: 'spec:minimal',
      title: 'Minimal',
      version: '1',
    });
    expect(result.manufacturing.preferredLayerCount).toBe(2);
    expect(result.environmental.operatingTemperature.maximum.value).toBe(70);
    expect(result.compliance.standards).toEqual([]);
  });

  it('rejects quantities with the wrong engineering dimension', () => {
    expect(() =>
      designSpecificationSchema.parse({
        id: 'spec:bad',
        title: 'Bad',
        version: '1',
        mechanical: { maximumWidth: { value: 5, unit: 'V' } },
      }),
    ).toThrow(/Expected length/);
  });

  it('keeps the policy JSON fixture conformant', async () => {
    const profile = JSON.parse(
      await readFile('fixtures/requirements/organization-policy.v1.json', 'utf8'),
    ) as unknown;
    expect(policyProfileSchema.parse(profile).settings).toHaveLength(2);
  });
});
