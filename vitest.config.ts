import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { z } from 'zod';

const productionCoverage = z
  .object({
    coverage: z.object({
      include: z.array(z.string().min(1)).min(1),
      exclude: z.array(z.string().min(1)),
      thresholds: z.object({
        lines: z.number().min(0).max(100),
        functions: z.number().min(0).max(100),
        branches: z.number().min(0).max(100),
        statements: z.number().min(0).max(100),
      }),
    }),
  })
  .parse(
    JSON.parse(
      readFileSync(new URL('./config/production-quality-policy.v1.json', import.meta.url), 'utf8'),
    ) as unknown,
  ).coverage;
export default defineConfig({
  test: {
    include: ['**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'json-summary', 'lcov', 'html'],
      include: productionCoverage.include,
      exclude: productionCoverage.exclude,
      thresholds: productionCoverage.thresholds,
    },
  },
});
