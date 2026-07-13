import { spawnSync } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? ''))
  throw new Error('A stable release version is required.');
const prefix = await mkdtemp(join(tmpdir(), 'pcb-public-smoke-'));

try {
  let installed = false;
  for (let attempt = 1; attempt <= 5 && !installed; attempt += 1) {
    const result = executeNpm([
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--prefix',
      prefix,
      `@whitechart-studio/pcb-cli@${version}`,
      `@whitechart-studio/pcb-mcp-server@${version}`,
    ]);
    installed = result.status === 0;
    if (!installed && attempt < 5) await new Promise((resolve) => setTimeout(resolve, 10_000));
    if (!installed && attempt === 5) fail(result);
  }
  const extension = process.platform === 'win32' ? '.cmd' : '';
  const cli = join(prefix, 'node_modules', '.bin', `pcb${extension}`);
  const mcp = join(prefix, 'node_modules', '.bin', `pcb-mcp${extension}`);
  const actual = run(cli, ['--version']).stdout.trim();
  if (actual !== version)
    throw new Error(`Public CLI version ${actual} does not match ${version}.`);
  const doctor = execute(cli, ['doctor']);
  if (![0, 4].includes(doctor.status ?? -1)) fail(doctor);

  const client = new Client({ name: 'public-release-smoke', version: '1.0.0' });
  await access(mcp);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(prefix, 'node_modules', '@whitechart-studio', 'pcb-mcp-server', 'dist/main.js')],
    stderr: 'pipe',
  });
  const signal = AbortSignal.timeout(10_000);
  await client.connect(transport, { signal });
  const tools = await client.listTools({}, { signal });
  if (tools.tools.length < 10)
    throw new Error('Published MCP server exposed an incomplete tool surface.');
  await client.close();
  process.stdout.write(
    `Public release ${version} passed CLI, doctor, and ${tools.tools.length}-tool MCP smoke tests.\n`,
  );
} finally {
  await rm(prefix, { recursive: true, force: true });
}

function execute(command, args) {
  return spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, npm_config_cache: join(prefix, '.npm-cache') },
    shell: process.platform === 'win32' && command.endsWith('.cmd'),
  });
}
function executeNpm(args) {
  const npmCli = process.env['npm_execpath'];
  return npmCli ? execute(process.execPath, [npmCli, ...args]) : execute('npm', args);
}
function run(command, args) {
  const result = execute(command, args);
  if (result.error) throw result.error;
  if (result.status !== 0) fail(result, command);
  return result;
}
function fail(result, command = 'npm') {
  throw new Error(`${basename(command)} failed: ${(result.stderr || result.stdout).trim()}`);
}
