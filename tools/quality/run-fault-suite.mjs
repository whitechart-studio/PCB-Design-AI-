import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const policy = JSON.parse(
  await readFile(resolve(root, 'config/production-quality-policy.v1.json'), 'utf8'),
);
const output = resolve(
  root,
  process.env['QUALITY_OUTPUT'] ?? 'artifacts/quality/fault-injection-report.json',
);
const raw = resolve(root, 'artifacts/quality/fault-vitest.json');
await mkdir(dirname(output), { recursive: true });
const npmCli = process.env['npm_execpath'];
if (!npmCli) throw new Error('Fault suite must be launched through npm.');
const files = [
  'packages/infrastructure/src/process/process-runner.test.ts',
  'packages/infrastructure/src/editing/file-edit-transaction-adapter.test.ts',
  'packages/infrastructure/src/workspace/workspace-boundary.test.ts',
  'packages/core/src/application/services/operations-service.test.ts',
  'packages/adapter-kicad/src/ipc/kicad-ipc-query-adapter.test.ts',
];
const result = spawnSync(
  process.execPath,
  [npmCli, 'exec', '--', 'vitest', 'run', ...files, '--reporter=json', `--outputFile=${raw}`],
  {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  },
);
if (result.error) throw result.error;
const vitest = JSON.parse(await readFile(raw, 'utf8'));
const titles = (vitest.testResults ?? []).flatMap((suite) =>
  (suite.assertionResults ?? []).map((test) =>
    `${test.ancestorTitles?.join(' ')} ${test.title}`.toLowerCase(),
  ),
);
const matchers = {
  timeout: ['timed-out'],
  cancellation: ['aborted'],
  'process-crash': ['non-zero exit'],
  'partial-write': ['partial output'],
  'disk-full': ['disk full'],
  'concurrent-operation': ['concurrent mutation'],
  'output-limit': ['exhaust memory'],
  'transaction-recovery': ['interrupted apply'],
  'workspace-escape': ['escape'],
  'log-redaction': ['redacted environment'],
};
const cases = policy.requiredFaultCases.map((id) => ({
  id,
  status: (matchers[id] ?? []).some((needle) => titles.some((title) => title.includes(needle)))
    ? 'passed'
    : 'missing',
}));
const failed = result.status !== 0 || cases.some((item) => item.status !== 'passed');
const report = {
  schemaVersion: '1.0',
  status: failed ? 'failed' : 'passed',
  testFiles: vitest.numTotalTestSuites,
  tests: vitest.numTotalTests,
  cases,
};
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
if (failed) throw new Error(`Fault suite failed: ${(result.stderr || result.stdout).trim()}`);
process.stdout.write(`Fault injection passed for ${cases.length} mandatory cases.\n`);
