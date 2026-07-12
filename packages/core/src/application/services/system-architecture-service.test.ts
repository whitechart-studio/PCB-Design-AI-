import { describe, expect, it } from 'vitest';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { RequirementsPolicyService } from './requirements-policy-service.js';
import { SystemArchitectureService } from './system-architecture-service.js';

class Documents implements StructuredDocumentPort {
  constructor(private readonly values: Record<string, unknown>) {}
  load(path: string) {
    return Promise.resolve(this.values[path]);
  }
}
const specification = {
  id: 'spec:test',
  title: 'Controller',
  version: '1',
  electrical: {
    supplyRails: [
      {
        id: 'rail:logic',
        nominal: { value: 3.3, unit: 'V' },
        maximumCurrent: { value: 200, unit: 'mA' },
      },
    ],
  },
  interfaces: [{ id: 'interface:can', protocol: 'CAN-FD' }],
  compliance: { standards: ['IEC 61000'] },
};

describe('SystemArchitectureService', () => {
  it('generates deterministic blocks, domains, interfaces, and allocations', async () => {
    const documents = new Documents({ spec: specification });
    const service = new SystemArchitectureService(
      new RequirementsPolicyService(documents),
      documents,
    );
    const first = await service.generate('spec');
    const second = await service.generate('spec');
    expect(second).toEqual(first);
    expect(first.status).toBe('ready');
    expect(first.blocks.map(({ id }) => id)).toContain('block:rail:logic');
    expect(first.interfaces[0]?.protocol).toBe('CAN-FD');
    expect(first.powerDomains[0]?.nominal.value).toBe(3.3);
    expect(first.allocations.every(({ status }) => status === 'allocated')).toBe(true);
    expect(first.schematicApproval.allowed).toBe(true);
  });

  it('blocks schematic approval for unresolved explicit allocations', async () => {
    const documents = new Documents({
      spec: specification,
      intent: { allocationMode: 'explicit', blocks: [], allocations: [] },
    });
    const service = new SystemArchitectureService(
      new RequirementsPolicyService(documents),
      documents,
    );
    const result = await service.generate('spec', 'intent');
    expect(result.status).toBe('blocked');
    expect(result.schematicApproval.allowed).toBe(false);
    expect(result.schematicApproval.blockers).toHaveLength(result.requirements.length);
  });

  it('rejects allocations to unknown blocks', async () => {
    const documents = new Documents({
      spec: specification,
      intent: {
        allocationMode: 'explicit',
        allocations: [
          {
            requirementId: 'req:interface:interface:can',
            blockId: 'block:missing',
            rationale: 'invalid',
          },
        ],
      },
    });
    const service = new SystemArchitectureService(
      new RequirementsPolicyService(documents),
      documents,
    );
    await expect(service.generate('spec', 'intent')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
  });
});
