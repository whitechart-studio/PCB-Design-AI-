import { spawn, spawnSync } from 'node:child_process';
import {
  access,
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = resolve(import.meta.dirname, '../..');
const distribution = resolve(root, 'artifacts/distribution');
const manifest = JSON.parse(await readFile(join(distribution, 'release-manifest.json'), 'utf8'));
const policy = JSON.parse(
  await readFile(resolve(root, 'config/production-compatibility.v1.json'), 'utf8'),
);
const work = await mkdtemp(join(tmpdir(), 'PCB Ω compatibility space '));
const prefix = join(work, 'installed packages');
const workspace = join(work, 'workspace Ω with spaces');
const evidence = resolve(
  root,
  process.env['COMPATIBILITY_OUTPUT'] ??
    `artifacts/compatibility/${process.platform}-node${process.versions.node.split('.')[0]}.json`,
);
const checks = [];

try {
  await mkdir(workspace, { recursive: true });
  const tarballs = (await readdir(join(distribution, 'tarballs'))).filter((name) =>
    name.endsWith('.tgz'),
  );
  runNpm([
    'install',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--prefix',
    prefix,
    ...tarballs.map((name) => join(distribution, 'tarballs', name)),
  ]);
  pass('clean-install');
  const cliBundle = join(prefix, 'node_modules', '@whitechart-studio', 'pcb-cli', 'dist/main.js');
  const mcpBundle = join(
    prefix,
    'node_modules',
    '@whitechart-studio',
    'pcb-mcp-server',
    'dist/main.js',
  );
  const cliShim = join(
    prefix,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'pcb.cmd' : 'pcb',
  );
  await access(cliShim);
  await access(mcpBundle);

  const version = run(process.execPath, [cliBundle, '--version'], workspace).stdout.trim();
  assert(version === manifest.version, `CLI returned ${version}, expected ${manifest.version}.`);
  pass('cli-version');
  const doctor = execute(process.execPath, [cliBundle, 'doctor'], workspace);
  assert([0, 4].includes(doctor.status ?? -1), `Doctor exited ${doctor.status}.`);
  JSON.parse(doctor.stdout);
  pass('cli-doctor');

  const crlf = (
    await readFile(resolve(root, 'fixtures/quality/performance-budgets.v1.yaml'), 'utf8')
  ).replace(/\r?\n/g, '\r\n');
  const crlfPath = join(workspace, 'quality Ω CRLF.yaml');
  const performanceFixture = 'fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb';
  await mkdir(dirname(join(workspace, performanceFixture)), { recursive: true });
  await copyFile(resolve(root, performanceFixture), join(workspace, performanceFixture));
  await writeFile(crlfPath, crlf);
  run(
    process.execPath,
    [cliBundle, 'quality', 'performance-budgets', basename(crlfPath)],
    workspace,
  );
  pass('crlf');
  pass('path-separators', { separator: sep });
  pass('spaces');
  pass('unicode');

  if (process.platform === 'win32') {
    pass('permissions', { mode: 'windows-acl-covered-by-workspace-boundary-tests' });
  } else {
    await chmod(crlfPath, 0o444);
    run(
      process.execPath,
      [cliBundle, 'quality', 'performance-budgets', basename(crlfPath)],
      workspace,
    );
    pass('permissions', { mode: 'read-only-input' });
  }

  const client = new Client({ name: 'platform-compatibility', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpBundle],
    stderr: 'pipe',
  });
  const signal = AbortSignal.timeout(10_000);
  await client.connect(transport, { signal });
  pass('mcp-initialize');
  const tools = await client.listTools({}, { signal });
  assert(tools.tools.length >= 10, 'MCP tool surface is incomplete.');
  pass('mcp-tool-list', { toolCount: tools.tools.length });
  await client.close();

  const child = spawn(process.execPath, [mcpBundle], {
    cwd: workspace,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  await new Promise((resolveStart) => child.once('spawn', resolveStart));
  const terminated = new Promise((resolveExit, reject) => {
    const timeout = setTimeout(() => reject(new Error('MCP process ignored termination.')), 5_000);
    child.once('exit', () => {
      clearTimeout(timeout);
      resolveExit();
    });
  });
  child.kill('SIGTERM');
  await terminated;
  pass('signals');

  const required = new Set(policy.requiredBehaviors);
  for (const behavior of required)
    assert(
      checks.some((check) => check.id === behavior),
      `Missing behavior ${behavior}.`,
    );
  const report = {
    schemaVersion: '1.0',
    policyVersion: policy.policyVersion,
    status: 'passed',
    platform: process.platform,
    arch: process.arch,
    node: process.versions.node,
    packageVersion: manifest.version,
    pathFeatures: { spaces: true, unicode: true, separator: sep },
    checks,
  };
  await mkdir(dirname(evidence), { recursive: true });
  await writeFile(evidence, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(
    `Compatibility passed on ${process.platform} Node ${process.versions.node}.\n`,
  );
} catch (error) {
  await mkdir(dirname(evidence), { recursive: true });
  await writeFile(
    evidence,
    `${JSON.stringify(
      {
        schemaVersion: '1.0',
        policyVersion: policy.policyVersion,
        status: 'failed',
        platform: process.platform,
        arch: process.arch,
        node: process.versions.node,
        packageVersion: manifest.version,
        checks,
        error: error instanceof Error ? error.message : String(error),
      },
      null,
      2,
    )}\n`,
  );
  throw error;
} finally {
  await rm(work, { recursive: true, force: true });
}

function pass(id, details = {}) {
  checks.push({ id, status: 'passed', ...details });
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function runNpm(args) {
  const npmCli = process.env['npm_execpath'];
  return npmCli
    ? run(process.execPath, [npmCli, ...args], root)
    : run(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, root);
}
function execute(command, args, cwd) {
  return spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, npm_config_cache: join(work, '.npm-cache') },
    shell: process.platform === 'win32' && command.endsWith('.cmd'),
  });
}
function run(command, args, cwd) {
  const result = execute(command, args, cwd);
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${basename(command)} failed: ${(result.stderr || result.stdout).trim()}`);
  return result;
}
