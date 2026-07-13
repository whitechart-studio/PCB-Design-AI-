import { describe, expect, it } from 'vitest';
import type { SymbolCatalogRecord } from '@pcb/contracts';
import { SchematicPatternService } from './schematic-pattern-service.js';
import { FakeSchematicKnowledgeStore, resolverSymbols } from './schematic-resolver-service.test.js';

const buckSymbols: SymbolCatalogRecord[] = [
  ...resolverSymbols,
  {
    schemaVersion: '1.0',
    id: 'symbol:TPS62933',
    libraryId: 'Regulator:TPS62933',
    name: 'TPS62933',
    sourcePath: 'ti.kicad_sym',
    sourceHash: `sha256:${'f'.repeat(64)}`,
    aliases: ['ti-buck'],
    properties: {},
    sourceIds: ['source:ti-tps62933-datasheet'],
    maturity: 'equation-aware',
    pins: [
      pin('1', 'VIN', 'power_in', 'vin'),
      pin('2', 'GND', 'power_in', 'ground'),
      pin('3', 'SW', 'power_out', 'switch'),
      pin('4', 'FB', 'input', 'feedback'),
      pin('5', 'EN', 'input', 'enable'),
      pin('6', 'BOOT', 'passive', 'bootstrap'),
    ],
    supportCircuits: [
      {
        id: 'claim:tps62933-buck-support',
        kind: 'buck-regulator',
        sourceIds: ['source:ti-tps62933-datasheet', 'equation:power:buck:v1'],
        rationale:
          'Buck regulator requires input/output capacitance, inductor, feedback divider, and bootstrap capacitor.',
        requiredPinRoles: ['vin', 'ground', 'switch', 'feedback'],
        optionalPinRoles: ['enable', 'bootstrap', 'power-good'],
        generatedComponentKinds: ['capacitor', 'inductor', 'resistor'],
      },
    ],
    layoutCautions: [
      {
        id: 'claim:tps62933-hot-loop',
        sourceIds: ['source:ti-tps62933-datasheet'],
        rationale: 'Input loop controls switching current.',
        severity: 'warning',
        objectRole: 'input-capacitor',
        message: 'Place input capacitor close to VIN and GND pins.',
      },
    ],
  },
  passive('symbol:C', 'Device:C', 'C', 'capacitor'),
  passive('symbol:L', 'Device:L', 'L', 'inductor'),
];

describe('SchematicPatternService', () => {
  it('lists and explains deterministic support-circuit patterns', () => {
    const service = new SchematicPatternService(new FakeSchematicKnowledgeStore());
    expect(service.list().patterns.map(({ id }) => id)).toContain('pull-up');
    expect(service.list().patterns.map(({ id }) => id)).toContain('buck-regulator');
    expect(service.explain('pull-up')).toMatchObject({
      requiredOptions: ['target', 'rail', 'value'],
    });
    expect(service.explain('buck-regulator')).toMatchObject({
      requiredOptions: ['target', 'vin', 'vout', 'iout'],
    });
  });

  it('drafts a pull-up support circuit as valid schematic intent', async () => {
    const service = new SchematicPatternService(new FakeSchematicKnowledgeStore());
    const result = await service.draft({
      pattern: 'pull-up',
      target: 'MCU:ESP32.EN',
      rail: '3V3',
      value: '10k',
    });
    expect(result.validation.valid).toBe(true);
    expect(result.intent.supportCircuits).toMatchObject([{ kind: 'pull-up' }]);
    expect(result.intent.connections).toHaveLength(2);
  });

  it('refuses missing or ambiguous component knowledge', async () => {
    await expect(
      new SchematicPatternService(
        new FakeSchematicKnowledgeStore(resolverSymbols.slice(0, 1)),
      ).draft({
        pattern: 'pull-up',
        target: 'MCU:ESP32.EN',
        rail: '3V3',
        value: '10k',
      }),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
    await expect(
      new SchematicPatternService(new FakeSchematicKnowledgeStore()).draft({
        pattern: 'pull-up',
        target: 'esp.EN',
        rail: '3V3',
        value: '10k',
      }),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
  });

  it('drafts a TI-style buck regulator support circuit with equation-derived values', async () => {
    const service = new SchematicPatternService(new FakeSchematicKnowledgeStore(buckSymbols));
    const result = await service.draft({
      pattern: 'buck-regulator',
      target: 'Regulator:TPS62933',
      vin: '12V',
      vinMax: '24V',
      vout: '5V',
      iout: '2A',
      frequency: '1MHz',
      rippleCurrent: '30%',
      rippleVoltage: '50mV',
    });

    expect(result.validation.valid).toBe(true);
    const supportCircuit = result.intent.supportCircuits[0]!;
    expect(supportCircuit.kind).toBe('buck-regulator');
    expect(supportCircuit.evidenceIds).toContain('equation:power:buck:v1');
    expect(result.intent.components).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reference: 'L1', value: '6.597uH' }),
        expect.objectContaining({ reference: 'R1', value: '525kOhm' }),
        expect.objectContaining({ reference: 'C3', value: '100nF' }),
      ]),
    );
    expect(result.intent.components[0]?.fields).toMatchObject({
      RequiredSupportCircuits: 'buck-regulator',
      EquationSet: 'equation:power:buck:v1',
    });
  });

  it('blocks buck drafts without trusted support-circuit knowledge or exact component identity', async () => {
    await expect(
      new SchematicPatternService(new FakeSchematicKnowledgeStore(resolverSymbols)).draft({
        pattern: 'buck-regulator',
        target: 'Power:LDO',
        vin: '12V',
        vout: '5V',
        iout: '1A',
      }),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });

    await expect(
      new SchematicPatternService(
        new FakeSchematicKnowledgeStore([
          ...buckSymbols,
          {
            ...buckSymbols.find((symbol) => symbol.id === 'symbol:TPS62933')!,
            id: 'symbol:TPS62933_ALT',
            libraryId: 'Regulator:TPS62933_ALT',
          },
        ]),
      ).draft({
        pattern: 'buck-regulator',
        target: 'ti-buck',
        vin: '12V',
        vout: '5V',
        iout: '1A',
      }),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
  });
});

function pin(
  number: string,
  name: string,
  electricalType: string,
  role: string,
): SymbolCatalogRecord['pins'][number] {
  return {
    number,
    name,
    electricalType,
    role,
    aliases: [name.toLowerCase()],
    unit: 1,
    hidden: false,
    source: { path: 'ti.kicad_sym', line: Number(number) },
  };
}

function passive(id: string, libraryId: string, name: string, alias: string): SymbolCatalogRecord {
  return {
    schemaVersion: '1.0',
    id,
    libraryId,
    name,
    sourcePath: 'device.kicad_sym',
    sourceHash: `sha256:${'9'.repeat(64)}`,
    aliases: [alias],
    properties: {},
    pins: [pin('1', '1', 'passive', 'terminal'), pin('2', '2', 'passive', 'terminal')],
  };
}
