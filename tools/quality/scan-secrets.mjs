import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(root, process.env['QUALITY_OUTPUT'] ?? 'artifacts/quality/secret-scan.json');
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
const patterns = [
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['github-token', /\bgh[opusr]_[A-Za-z0-9]{30,}\b/],
  ['npm-token', /\bnpm_[A-Za-z0-9]{30,}\b/],
  ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
];
const findings = [];
for (const file of files) {
  let text;
  try {
    text = await readFile(resolve(root, file), 'utf8');
  } catch {
    continue;
  }
  for (const [kind, pattern] of patterns) {
    if (pattern.test(text)) findings.push({ file, kind, severity: 'critical' });
  }
}
await mkdir(dirname(output), { recursive: true });
await writeFile(
  output,
  `${JSON.stringify({ schemaVersion: '1.0', status: findings.length ? 'failed' : 'passed', scannedFiles: files.length, findings }, null, 2)}\n`,
);
if (findings.length)
  throw new Error(`Secret scan found ${findings.length} committed credential pattern(s).`);
process.stdout.write(`Secret scan passed for ${files.length} tracked files.\n`);
