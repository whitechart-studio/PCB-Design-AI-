import { describe, expect, it } from 'vitest';
import type { SchematicReadModel } from '@pcb/contracts';
import { EngineeringErcService } from './engineering-erc-service.js';
import { SchematicService } from './schematic-service.js';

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
      id: 'u1',
      reference: 'U1',
      value: 'MCU',
      libraryId: 'MCU:Test',
      position: { x: 10, y: 10, unit: 'mm' },
      pins: [
        {
          number: '1',
          name: 'RESET',
          electricalType: 'input',
          position: { x: 5, y: 10, unit: 'mm' },
        },
      ],
      source: { path: 'controller.kicad_sch', uuid: 'u1' },
    },
  ],
  wires: [],
  labels: [],
  junctions: [],
  diagnostics: [],
};

describe('EngineeringErcService', () => {
  it('reports evidence-linked floating inputs and metadata gaps', async () => {
    const service = new EngineeringErcService(
      new SchematicService({ read: () => Promise.resolve(model) }),
      { load: () => Promise.resolve({}) },
    );
    const report = await service.run('controller.kicad_sch');
    expect(report.passed).toBe(false);
    expect(report.findings.map((finding) => finding.code)).toContain('ENG_FLOATING_INPUT');
    expect(report.findings.every((finding) => finding.id && finding.remediation)).toBe(true);
  });

  it('applies only scoped suppressions with justification', async () => {
    const service = new EngineeringErcService(
      new SchematicService({ read: () => Promise.resolve(model) }),
      {
        load: () =>
          Promise.resolve({
            schemaVersion: '1.0',
            failOn: 'error',
            suppressions: [
              {
                code: 'ENG_FLOATING_INPUT',
                scope: 'u1',
                justification: 'Reserved for isolated assembly variant.',
              },
            ],
          }),
      },
    );
    const report = await service.run('controller.kicad_sch', 'policy.yaml');
    expect(report.passed).toBe(true);
    expect(report.findings.find((finding) => finding.code === 'ENG_FLOATING_INPUT')).toMatchObject({
      severity: 'info',
      excluded: true,
    });
  });
});
