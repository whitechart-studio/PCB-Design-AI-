import { readFile } from 'node:fs/promises';
import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';
import { ComponentSelectionService } from './component-selection-service.js';

describe('ComponentSelectionService', () => {
  const documents = {
    load: async (path: string) => parseYaml(await readFile(path, 'utf8')) as unknown,
  };

  it('ranks eligible candidates and explains every weighted constraint', async () => {
    const result = await new ComponentSelectionService(
      documents,
      () => new Date('2026-07-12T00:00:00Z'),
    ).rank('fixtures/components/regulator-selection.v1.yaml');
    expect(result.ranking[0]).toMatchObject({
      componentId: 'component:regulator-3v3',
      eligible: true,
      score: 100,
      totalCost: 420,
    });
    expect(result.ranking[0]?.scoreBreakdown).toHaveLength(5);
    expect(result.ranking[1]).toMatchObject({
      componentId: 'component:regulator-3v3-alt',
      eligible: false,
    });
  });

  it('never allows aggregate score to override hard constraints and surfaces stale evidence', async () => {
    const result = await new ComponentSelectionService(
      documents,
      () => new Date('2026-07-12T00:00:00Z'),
    ).rank('fixtures/components/regulator-selection.v1.yaml');
    const rejected = result.ranking[1]!;
    expect(
      rejected.findings.filter((finding) => finding.code === 'HARD_CONSTRAINT_FAILED').length,
    ).toBeGreaterThan(0);
    expect(rejected.findings).toContainEqual(
      expect.objectContaining({ code: 'SUPPLY_EVIDENCE_STALE', severity: 'warning' }),
    );
  });
});
