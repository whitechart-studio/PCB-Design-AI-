import { performance } from 'node:perf_hooks';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = resolve(import.meta.dirname, '../..');
const policy = JSON.parse(
  await readFile(resolve(root, 'config/production-quality-policy.v1.json'), 'utf8'),
);
const output = resolve(
  root,
  process.env['QUALITY_OUTPUT'] ?? 'artifacts/quality/performance-report.json',
);
const distribution = resolve(root, 'artifacts/distribution');
const cli = resolve(distribution, 'packages/cli/dist/main.js');
const mcp = resolve(distribution, 'packages/mcp/dist/main.js');
const samples = policy.performance.samples;
const measurements = [];

await measure('cli-startup', () => run(cli, ['--version']));
await measure('representative-command', () =>
  run(cli, ['quality', 'performance-budgets', 'fixtures/quality/performance-budgets.v1.yaml']),
);
await measure('large-project-inspection', () =>
  run(cli, ['board', 'inspect', 'fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb']),
);
await measure('mcp-initialize-and-list', async () => {
  const client = new Client({ name: 'performance-gate', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcp],
    stderr: 'pipe',
  });
  const signal = AbortSignal.timeout(10_000);
  await client.connect(transport, { signal });
  await client.listTools({}, { signal });
  await client.close();
});

const failed = measurements.filter((item) => item.medianMs > item.budgetMs);
const report = {
  schemaVersion: '1.0',
  status: failed.length ? 'failed' : 'passed',
  platform: process.platform,
  arch: process.arch,
  node: process.versions.node,
  measurements,
};
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
if (failed.length)
  throw new Error(`Performance budgets failed: ${failed.map((item) => item.id).join(', ')}.`);
process.stdout.write(`Performance budgets passed for ${measurements.length} operations.\n`);

async function measure(id, operation) {
  const values = [];
  for (let index = 0; index < samples; index += 1) {
    const start = performance.now();
    await operation();
    values.push(Number((performance.now() - start).toFixed(3)));
  }
  values.sort((a, b) => a - b);
  measurements.push({
    id,
    samplesMs: values,
    medianMs: values[Math.floor(values.length / 2)],
    budgetMs: policy.performance.budgetsMs[id],
  });
}
function run(script, args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (![0, 4].includes(result.status ?? -1))
    throw new Error(`${script} failed: ${(result.stderr || result.stdout).trim()}`);
}
