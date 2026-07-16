import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(
  root,
  process.env['QUALITY_OUTPUT'] ?? 'artifacts/quality/dependency-review.json',
);
const policy = JSON.parse(
  await readFile(resolve(root, 'config/production-quality-policy.v1.json'), 'utf8'),
);
const current = JSON.parse(await readFile(resolve(root, 'package-lock.json'), 'utf8'));
const baseRevision = process.env['DEPENDENCY_REVIEW_BASE_SHA'] ?? 'origin/main';
let baseline;
try {
  baseline = JSON.parse(
    execFileSync('git', ['show', `${baseRevision}:package-lock.json`], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    }),
  );
} catch (error) {
  throw new Error(`Unable to load package-lock.json from ${baseRevision}.`, { cause: error });
}

const before = productionPackages(baseline);
const after = productionPackages(current);
const allowed = new Set(policy.licenses.allowed);
const changes = [];
const findings = [];
for (const path of new Set([...before.keys(), ...after.keys()])) {
  const previous = before.get(path);
  const next = after.get(path);
  if (previous?.version === next?.version && previous?.integrity === next?.integrity) continue;
  const change = {
    path,
    status: !previous ? 'added' : !next ? 'removed' : 'updated',
    ...(previous ? { previousVersion: previous.version } : {}),
    ...(next ? { version: next.version, license: next.license ?? null } : {}),
  };
  changes.push(change);
  if (next && (typeof next.license !== 'string' || !allowed.has(next.license)))
    findings.push({
      code: 'unapproved-license',
      severity: 'blocking',
      path,
      license: next.license ?? null,
      message: `${path} uses an unapproved or missing production license.`,
    });
}

const report = {
  schemaVersion: '1.0',
  baseRevision,
  status: findings.length ? 'failed' : 'passed',
  summary: {
    added: changes.filter((item) => item.status === 'added').length,
    updated: changes.filter((item) => item.status === 'updated').length,
    removed: changes.filter((item) => item.status === 'removed').length,
  },
  changes: changes.sort((left, right) => left.path.localeCompare(right.path)),
  findings,
};
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
if (findings.length)
  throw new Error(`Dependency review failed with ${findings.length} finding(s).`);
process.stdout.write(`Dependency review passed for ${changes.length} lockfile change(s).\n`);

function productionPackages(lock) {
  return new Map(
    Object.entries(lock.packages ?? {}).filter(
      ([path, entry]) =>
        path.startsWith('node_modules/') && entry.dev !== true && entry.link !== true,
    ),
  );
}
