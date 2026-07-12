import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: [
        'packages/core/src/application/pcb-service.ts',
        'packages/core/src/domain/errors.ts',
        'packages/kicad-adapter/src/kicad-cli-adapter.ts',
        'packages/kicad-adapter/src/process-runner.ts',
      ],
      thresholds: { lines: 70, functions: 70, branches: 70, statements: 70 },
    },
  },
});
