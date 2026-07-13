import { spawnSync } from 'node:child_process';
import { access, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = resolve(import.meta.dirname, '../..');
const distribution = join(root, 'artifacts/distribution');
const manifest = JSON.parse(await readFile(join(distribution, 'release-manifest.json'), 'utf8'));
const tarballs = (await readdir(join(distribution, 'tarballs'))).filter((name) =>
  name.endsWith('.tgz'),
);
const cliTarball = required(tarballs, 'whitechart-studio-pcb-cli-');
const mcpTarball = required(tarballs, 'whitechart-studio-pcb-mcp-server-');
const prefix = await mkdtemp(join(tmpdir(), 'pcb-distribution-smoke-'));

try {
  runNpm([
    'install',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--prefix',
    prefix,
    join(distribution, 'tarballs', cliTarball),
    join(distribution, 'tarballs', mcpTarball),
  ]);
  const bin = join(prefix, 'node_modules', '.bin');
  const cli = join(bin, process.platform === 'win32' ? 'pcb.cmd' : 'pcb');
  const mcp = join(bin, process.platform === 'win32' ? 'pcb-mcp.cmd' : 'pcb-mcp');
  const version = run(cli, ['--version']).stdout.trim();
  if (version !== manifest.version)
    throw new Error(`CLI version ${version} does not match ${manifest.version}.`);
  if (!run(cli, ['--help']).stdout.includes('Professional KiCad automation CLI'))
    throw new Error('Installed CLI help output is invalid.');
  const doctor = execute(cli, ['doctor']);
  if (![0, 4].includes(doctor.status ?? -1))
    throw new Error(`Installed CLI doctor failed with ${doctor.status}.`);
  const report = JSON.parse(doctor.stdout);
  if (!['ready', 'degraded', 'unavailable', 'incompatible'].includes(report.status))
    throw new Error('Installed CLI doctor returned an invalid capability report.');

  const client = new Client({ name: 'distribution-smoke', version: '1.0.0' });
  await access(mcp);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(prefix, 'node_modules', '@whitechart-studio', 'pcb-mcp-server', 'dist/main.js')],
    stderr: 'pipe',
  });
  const timeout = AbortSignal.timeout(10_000);
  await client.connect(transport, { signal: timeout });
  const tools = await client.listTools({}, { signal: timeout });
  if (tools.tools.length < 10)
    throw new Error('Installed MCP server exposed an incomplete tool surface.');
  await client.close();

  await assertPackageInventory(join(distribution, 'packages', 'cli'));
  await assertPackageInventory(join(distribution, 'packages', 'mcp'));
  process.stdout.write(
    `Clean-install smoke passed for CLI ${version} and ${tools.tools.length} MCP tools.\n`,
  );
} finally {
  await rm(prefix, { recursive: true, force: true });
}

function required(names, prefix) {
  const matches = names.filter((name) => name.startsWith(prefix));
  if (matches.length !== 1)
    throw new Error(`Expected one ${prefix} tarball; found ${matches.length}.`);
  return matches[0];
}
function run(command, args) {
  const result = execute(command, args);
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${basename(command)} failed: ${(result.stderr || result.stdout).trim()}`);
  return result;
}
function runNpm(args) {
  const npmCli = process.env['npm_execpath'];
  return npmCli ? run(process.execPath, [npmCli, ...args]) : run('npm', args);
}
function execute(command, args) {
  return spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, npm_config_cache: join(prefix, '.npm-cache') },
    shell: process.platform === 'win32' && command.endsWith('.cmd'),
  });
}
async function assertPackageInventory(directory) {
  const entries = (await readdir(directory)).sort();
  if (entries.join(',') !== 'LICENSE,README.md,dist,package.json')
    throw new Error(`Unexpected package inventory in ${directory}: ${entries.join(', ')}.`);
  const bundle = await readFile(join(directory, 'dist/main.js'), 'utf8');
  if (/\b(?:from\s+|require\()(["'])@pcb\//.test(bundle))
    throw new Error(`Package bundle contains an internal workspace dependency: ${directory}.`);
}
