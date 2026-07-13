import { spawnSync } from 'node:child_process';
import { access, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const work = await mkdtemp(join(tmpdir(), 'pcb-package-lifecycle-'));
const prefix = join(work, 'install');

try {
  const releases = [];
  for (const version of ['0.0.1-lifecycle.0', '0.0.2-lifecycle.0']) {
    const output = join(work, version);
    run('node', ['tools/release/build-distribution.mjs'], root, {
      RELEASE_VERSION: version,
      DISTRIBUTION_OUTPUT: output,
    });
    releases.push({ version, tarballs: await tarballs(output) });
  }
  install(releases[0]);
  assertVersion(releases[0].version);
  install(releases[1]);
  assertVersion(releases[1].version);
  install(releases[0]);
  assertVersion(releases[0].version);
  runNpm([
    'uninstall',
    '--prefix',
    prefix,
    '@whitechart-studio/pcb-cli',
    '@whitechart-studio/pcb-mcp-server',
  ]);
  await assertMissing(join(prefix, 'node_modules', '.bin', executable('pcb')));
  await assertMissing(join(prefix, 'node_modules', '.bin', executable('pcb-mcp')));
  process.stdout.write('Install, upgrade, downgrade, and uninstall lifecycle smoke passed.\n');
} finally {
  await rm(work, { recursive: true, force: true });
}

function install(release) {
  runNpm([
    'install',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--prefix',
    prefix,
    ...release.tarballs,
  ]);
}
function runNpm(args) {
  const npmCli = process.env['npm_execpath'];
  return npmCli ? run(process.execPath, [npmCli, ...args]) : run('npm', args);
}
function assertVersion(version) {
  const result = run(join(prefix, 'node_modules', '.bin', executable('pcb')), ['--version']);
  if (result.stdout.trim() !== version)
    throw new Error(`Expected ${version}; received ${result.stdout.trim()}.`);
}
async function tarballs(output) {
  return (await readdir(join(output, 'tarballs')))
    .filter((name) => name.endsWith('.tgz'))
    .map((name) => join(output, 'tarballs', name));
}
function executable(name) {
  return process.platform === 'win32' ? `${name}.cmd` : name;
}
function run(command, args, cwd = root, extraEnv = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...extraEnv, npm_config_cache: join(work, '.npm-cache') },
    shell: process.platform === 'win32' && command.endsWith('.cmd'),
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} failed: ${(result.stderr || result.stdout).trim()}`);
  return result;
}
async function assertMissing(path) {
  try {
    await access(path);
    throw new Error(`Uninstall left executable behind: ${path}`);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}
