import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(
  root,
  process.env['QUALITY_OUTPUT'] ?? 'artifacts/quality/policy-report.json',
);
const compatibility = await json('config/production-compatibility.v1.json');
const policy = await json('config/production-quality-policy.v1.json');
const waivers = await json(policy.waiversFile);
const lock = await json('package-lock.json');
const findings = [];

requireValue(
  compatibility.schemaVersion === '1.0',
  'compatibility-schema',
  'Compatibility schema must be 1.0.',
);
requireValue(
  policy.schemaVersion === '1.0',
  'quality-schema',
  'Quality policy schema must be 1.0.',
);
const expected = new Set(
  ['ubuntu-latest', 'macos-latest', 'windows-latest'].flatMap((os) =>
    [20, 22].map((node) => `${os}:${node}`),
  ),
);
const actual = new Set(compatibility.requiredPlatforms.map((item) => `${item.os}:${item.node}`));
for (const combination of expected)
  requireValue(
    actual.has(combination),
    'platform-matrix',
    `Missing required platform ${combination}.`,
  );
requireValue(
  actual.size === expected.size,
  'platform-matrix',
  'Required platform matrix contains an unreviewed combination.',
);
requireValue(
  compatibility.deprecation.minimumNoticeDays >= 180,
  'deprecation',
  'Deprecation notice must be at least 180 days.',
);
requireValue(
  compatibility.kicad.required.every((item) => /@sha256:[a-f0-9]{64}$/.test(item.image)),
  'container-pin',
  'Required KiCad images must be digest-pinned.',
);
const requiredCoverageIncludes = ['apps/*/src/**/*.ts', 'packages/*/src/**/*.ts'];
const permittedCoverageExcludes = new Set([
  '**/*.test.ts',
  '**/index.ts',
  'packages/testing/src/**/*.ts',
]);
requireValue(
  requiredCoverageIncludes.every((pattern) => policy.coverage.include.includes(pattern)),
  'coverage-scope',
  'Coverage must include every CLI, MCP, and package production source.',
);
requireValue(
  policy.coverage.exclude.every((pattern) => permittedCoverageExcludes.has(pattern)),
  'coverage-exclusions',
  'Coverage contains an exclusion outside tests, barrel files, or test helpers.',
);
for (const [metric, minimum] of Object.entries({
  lines: 70,
  functions: 70,
  branches: 65,
  statements: 70,
}))
  requireValue(
    policy.coverage.thresholds[metric] >= minimum,
    'coverage-threshold',
    `${metric} coverage cannot be lower than ${minimum}%.`,
  );
requireValue(
  policy.security.secretTolerance === 0,
  'secret-policy',
  'Committed-secret tolerance must remain zero.',
);
requireValue(
  ['critical', 'high'].every((severity) => policy.security.blockedSeverities.includes(severity)),
  'vulnerability-policy',
  'Critical and high vulnerabilities must remain blocking.',
);
requireValue(
  policy.security.automaticBlockWhenFixAvailable === true &&
    policy.security.retainUnfixedFindings === true &&
    policy.security.requireExploitabilityReview === true,
  'vulnerability-triage',
  'Fixable findings must block while unfixed findings remain retained for exploitability review.',
);

const now = new Date();
const nonWaivable = new Set(policy.nonWaivableGates);
for (const waiver of waivers.waivers) {
  const required = [
    'id',
    'gate',
    'owner',
    'reason',
    'approvedBy',
    'issue',
    'createdAt',
    'expiresAt',
  ];
  requireValue(
    required.every((field) => typeof waiver[field] === 'string' && waiver[field]),
    'waiver-fields',
    `Waiver ${waiver.id ?? '<unknown>'} is incomplete.`,
  );
  requireValue(
    !nonWaivable.has(waiver.gate),
    'waiver-prohibited',
    `Gate ${waiver.gate} cannot be waived.`,
  );
  const created = new Date(waiver.createdAt);
  const expires = new Date(waiver.expiresAt);
  requireValue(
    Number.isFinite(created.valueOf()) && Number.isFinite(expires.valueOf()),
    'waiver-date',
    `Waiver ${waiver.id} has invalid dates.`,
  );
  requireValue(
    expires > now,
    'waiver-expired',
    `Waiver ${waiver.id} expired at ${waiver.expiresAt}.`,
  );
  requireValue(
    (expires - created) / 86_400_000 <= policy.maximumWaiverDays,
    'waiver-duration',
    `Waiver ${waiver.id} exceeds ${policy.maximumWaiverDays} days.`,
  );
}

const allowed = new Set(policy.licenses.allowed);
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path.startsWith('node_modules/') || entry.dev === true || entry.link === true) continue;
  requireValue(
    typeof entry.license === 'string' && allowed.has(entry.license),
    'license-policy',
    `${path} uses unapproved license ${entry.license ?? '<missing>'}.`,
  );
}

const report = {
  schemaVersion: '1.0',
  policyVersion: policy.policyVersion,
  revision:
    process.env['GITHUB_SHA'] ??
    execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  status: findings.length === 0 ? 'passed' : 'failed',
  requiredPlatformCount: actual.size,
  activeWaivers: waivers.waivers,
  findings,
};
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
if (findings.length)
  throw new Error(`Production policy failed with ${findings.length} finding(s).`);
process.stdout.write(
  `Production policy passed for ${actual.size} required platform combinations.\n`,
);

function requireValue(condition, code, message) {
  if (!condition) findings.push({ code, severity: 'blocking', message });
}
async function json(path) {
  return JSON.parse(await readFile(resolve(root, path), 'utf8'));
}
