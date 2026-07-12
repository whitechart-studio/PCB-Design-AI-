import { describe, expect, it } from 'vitest';
import type { SchematicReadModel } from '@pcb/contracts';
import { SchematicService } from './schematic-service.js';

const point = (x: number, y: number) => ({ x, y, unit: 'mm' as const });
const model: SchematicReadModel = {
  schemaVersion: '1.0',
  sourcePath: 'controller.kicad_sch',
  sourceHash: `sha256:${'a'.repeat(64)}`,
  kicadVersion: '20250114',
  sheets: [
    {
      id: 'root',
      name: 'Root',
      file: 'controller.kicad_sch',
      source: { path: 'controller.kicad_sch', uuid: 'root' },
    },
  ],
  symbols: [
    {
      id: 'r1',
      reference: 'R1',
      value: '4.7k',
      libraryId: 'Device:R',
      position: point(20, 20),
      source: { path: 'controller.kicad_sch', uuid: 'r1' },
      pins: [
        { number: '1', name: 'A', electricalType: 'passive', position: point(15, 20) },
        { number: '2', name: 'B', electricalType: 'passive', position: point(20, 25) },
      ],
    },
    {
      id: 'j1',
      reference: 'J1',
      value: 'DEBUG',
      libraryId: 'Connector:J',
      position: point(40, 20),
      source: { path: 'controller.kicad_sch', uuid: 'j1' },
      pins: [
        { number: '1', name: 'SCL', electricalType: 'bidirectional', position: point(35, 20) },
        { number: '2', name: 'GND', electricalType: 'power_in', position: point(45, 20) },
      ],
    },
  ],
  wires: [
    {
      id: 'w1',
      points: [point(15, 20), point(35, 20)],
      source: { path: 'controller.kicad_sch', uuid: 'w1' },
    },
    {
      id: 'w2',
      points: [point(20, 25), point(20, 30)],
      source: { path: 'controller.kicad_sch', uuid: 'w2' },
    },
  ],
  labels: [
    {
      id: 'l1',
      name: 'I2C_SCL',
      kind: 'global',
      position: point(15, 20),
      source: { path: 'controller.kicad_sch', uuid: 'l1' },
    },
    {
      id: 'l2',
      name: 'GND',
      kind: 'global',
      position: point(20, 30),
      source: { path: 'controller.kicad_sch', uuid: 'l2' },
    },
  ],
  junctions: [],
  diagnostics: [],
};

describe('SchematicService', () => {
  const service = new SchematicService({ read: () => Promise.resolve(model) });

  it('creates stable named nets and reports unconnected pins', async () => {
    const result = await service.netlist('controller.kicad_sch');
    expect(result.nets[0]).toMatchObject({ name: 'I2C_SCL', wireIds: ['w1'] });
    expect(result.nets[0]?.endpoints.map((pin) => `${pin.reference}.${pin.pinNumber}`)).toEqual([
      'J1.1',
      'R1.1',
    ]);
    expect(result.unconnectedPins).toHaveLength(1);
  });

  it('produces bounded deterministic engineering summaries', async () => {
    const result = await service.summary('controller.kicad_sch');
    expect(result.counts).toEqual({ sheets: 1, symbols: 2, nets: 2, pins: 4, unconnectedPins: 1 });
    expect(result.interfaces).toEqual(['I2C_SCL']);
    expect(result.powerRails).toEqual(['GND']);
    expect(result.components.map((component) => component.reference)).toEqual(['J1', 'R1']);
  });
});
