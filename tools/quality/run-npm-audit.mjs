import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(root, process.env['QUALITY_OUTPUT'] ?? 'artifacts/quality/npm-audit.json');
const npmCli = process.env['npm_execpath'];
const command = npmCli ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm';
const args = npmCli ? [npmCli, 'audit', '--json'] : ['audit', '--json'];
const result = spawnSync(command, args, {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
  shell: !npmCli && process.platform === 'win32',
});
if (result.error) throw result.error;
let audit;
try {
  audit = JSON.parse(result.stdout);
} catch {
  throw new Error(`npm audit did not return JSON: ${result.stderr.trim()}`);
}
const counts = audit.metadata?.vulnerabilities ?? {};
const blocked = Number(counts.critical ?? 0) + Number(counts.high ?? 0);
const report = {
  schemaVersion: '1.0',
  status: blocked === 0 ? 'passed' : 'failed',
  blockedSeverities: ['critical', 'high'],
  counts,
  audit,
};
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
if (blocked) throw new Error(`npm audit found ${blocked} critical/high vulnerability instance(s).`);
process.stdout.write('npm vulnerability policy passed.\n');
