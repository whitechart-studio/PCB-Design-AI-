import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  performanceBudgetSuiteSchema,
  qualityFixtureMatrixSchema,
  referenceDesignManifestSchema,
} from './quality.js';

const root = resolve(import.meta.dirname, '../../../..');

describe('production quality contracts', () => {
  it('accepts the committed fixture matrix and rejects drift-unsafe duplicates', async () => {
    const fixture: unknown = parse(
      await readFile(resolve(root, 'fixtures/quality/kicad-compatibility-matrix.v1.yaml'), 'utf8'),
    );
    const parsed = qualityFixtureMatrixSchema.safeParse(fixture);
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw parsed.error;
    const invalid = {
      ...parsed.data,
      docker: { ...parsed.data.docker, image: 'kicad/kicad:9.0.7' },
      fixtures: [parsed.data.fixtures[0], parsed.data.fixtures[0]],
    };
    const result = qualityFixtureMatrixSchema.safeParse(invalid);
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.map((issue) => issue.message)).toEqual(
        expect.arrayContaining([
          expect.stringContaining('Duplicate fixture id'),
          expect.stringContaining('pinned by digest'),
        ]),
      );
  });

  it('accepts committed performance budgets', async () => {
    const fixture: unknown = parse(
      await readFile(resolve(root, 'fixtures/quality/performance-budgets.v1.yaml'), 'utf8'),
    );
    expect(performanceBudgetSuiteSchema.safeParse(fixture).success).toBe(true);
  });

  it('reports every missing reference-design lifecycle stage', async () => {
    const fixture: unknown = parse(
      await readFile(resolve(root, 'examples/reference-design/reference-workflow.v1.yaml'), 'utf8'),
    );
    const parsed = referenceDesignManifestSchema.safeParse(fixture);
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw parsed.error;
    const result = referenceDesignManifestSchema.safeParse({
      ...parsed.data,
      stages: [parsed.data.stages[0]],
    });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(
        result.error.issues.filter((issue) => issue.message.includes('missing stage')).length,
      ).toBeGreaterThan(1);
  });
});
