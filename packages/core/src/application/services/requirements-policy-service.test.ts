import { describe, expect, it } from 'vitest';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { RequirementsPolicyService } from './requirements-policy-service.js';

class FakeDocuments implements StructuredDocumentPort {
  constructor(private readonly values: Record<string, unknown>) {}
  load(path: string) {
    return Promise.resolve(this.values[path]);
  }
}

const profile = (id: string, precedence: number, value: unknown) => ({
  schemaVersion: '1.0',
  id,
  kind: 'fabricator',
  version: '1',
  precedence,
  title: id,
  settings: [{ path: 'manufacturing.minimumClearance', value, enforcement: 'required' }],
});

describe('RequirementsPolicyService', () => {
  it('applies higher precedence and preserves override audit', async () => {
    const service = new RequirementsPolicyService(
      new FakeDocuments({
        low: profile('policy:low', 100, { value: 6, unit: 'mil' }),
        high: profile('policy:high', 500, { value: 0.2, unit: 'mm' }),
      }),
    );
    const result = await service.resolvePolicy(['low', 'high']);
    expect(result.status).toBe('resolved');
    expect(result.settings['manufacturing.minimumClearance']?.sourceProfileId).toBe('policy:high');
    expect(result.audit.some(({ action }) => action === 'overridden')).toBe(true);
  });

  it('reports equal-precedence disagreements without selecting a value', async () => {
    const service = new RequirementsPolicyService(
      new FakeDocuments({ a: profile('policy:a', 500, 0.15), b: profile('policy:b', 500, 0.2) }),
    );
    const result = await service.resolvePolicy(['a', 'b']);
    expect(result.status).toBe('conflicted');
    expect(result.conflicts[0]?.profileIds).toEqual(['policy:a', 'policy:b']);
    expect(result.settings['manufacturing.minimumClearance']).toBeUndefined();
  });

  it('validates and normalizes specifications', async () => {
    const service = new RequirementsPolicyService(
      new FakeDocuments({
        spec: {
          id: 'spec:test',
          title: 'Test',
          version: '1',
          mechanical: { maximumWidth: { value: 1, unit: 'in' } },
        },
      }),
    );
    expect((await service.validateSpecification('spec')).mechanical.maximumWidth?.value).toBe(25.4);
  });
});
