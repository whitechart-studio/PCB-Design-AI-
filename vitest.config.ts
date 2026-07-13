import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: [
        'packages/core/src/application/services/pcb-service.ts',
        'packages/core/src/application/services/knowledge-service.ts',
        'packages/core/src/application/services/requirements-policy-service.ts',
        'packages/core/src/application/services/system-architecture-service.ts',
        'packages/core/src/application/services/library-validation-service.ts',
        'packages/core/src/application/services/component-governance-service.ts',
        'packages/core/src/application/services/component-selection-service.ts',
        'packages/core/src/application/services/board-service.ts',
        'packages/core/src/application/services/schematic-service.ts',
        'packages/core/src/application/services/engineering-erc-service.ts',
        'packages/core/src/application/services/routing-rule-service.ts',
        'packages/core/src/application/services/manufacturing-drc-service.ts',
        'packages/core/src/application/services/board-analysis-service.ts',
        'packages/core/src/domain/errors.ts',
        'packages/adapter-kicad/src/cli/kicad-cli-adapter.ts',
        'packages/adapter-kicad/src/schematic/kicad-schematic-reader.ts',
        'packages/adapter-kicad/src/verification/kicad-report-parser.ts',
        'packages/adapter-kicad/src/board/kicad-board-reader.ts',
        'packages/infrastructure/src/process/process-runner.ts',
        'packages/infrastructure/src/knowledge/file-knowledge-store.ts',
        'packages/infrastructure/src/documents/structured-document-loader.ts',
      ],
      thresholds: { lines: 70, functions: 70, branches: 70, statements: 70 },
    },
  },
});
