import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(process.env['DISTRIBUTION_OUTPUT'] ?? join(root, 'artifacts/distribution'));
const packagesDirectory = join(output, 'packages');
const tarballsDirectory = join(output, 'tarballs');
const rootManifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const version = normalizedVersion(process.env['RELEASE_VERSION'] ?? rootManifest.version);
const repository = 'https://github.com/whitechart-studio/PCB-Design-AI-.git';
const revision =
  process.env['GITHUB_SHA'] ??
  execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const revisionTime = execFileSync('git', ['show', '-s', '--format=%cI', revision], {
  cwd: root,
  encoding: 'utf8',
}).trim();

await rm(output, { recursive: true, force: true });
await mkdir(packagesDirectory, { recursive: true });
await mkdir(tarballsDirectory, { recursive: true });

const products = [
  {
    id: 'cli',
    name: '@whitechart-studio/pcb-cli',
    description: 'Industrial-grade KiCad automation CLI',
    binary: 'pcb',
    entry: 'apps/cli/src/main.ts',
  },
  {
    id: 'mcp',
    name: '@whitechart-studio/pcb-mcp-server',
    description: 'Industrial-grade MCP server for governed KiCad automation',
    binary: 'pcb-mcp',
    entry: 'apps/mcp-server/src/main.ts',
  },
];

for (const product of products) {
  const directory = join(packagesDirectory, product.id);
  await mkdir(join(directory, 'dist'), { recursive: true });
  await build({
    absWorkingDir: root,
    entryPoints: [product.entry],
    outfile: join(directory, 'dist/main.js'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    sourcemap: false,
    minify: false,
    legalComments: 'none',
    define: { __PCB_VERSION__: JSON.stringify(version) },
  });
  const manifest = {
    name: product.name,
    version,
    description: product.description,
    license: 'Apache-2.0',
    type: 'commonjs',
    bin: { [product.binary]: 'dist/main.js' },
    files: ['dist', 'README.md', 'LICENSE'],
    engines: { node: '>=20.12' },
    repository: { type: 'git', url: repository },
    bugs: { url: 'https://github.com/whitechart-studio/PCB-Design-AI-/issues' },
    homepage: 'https://github.com/whitechart-studio/PCB-Design-AI-#readme',
    publishConfig: { access: 'public', provenance: true },
  };
  await writeFile(join(directory, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  await cp(join(root, 'LICENSE'), join(directory, 'LICENSE'));
  await writeFile(join(directory, 'README.md'), packageReadme(product));
  run('npm', ['pack', '--json', '--pack-destination', tarballsDirectory], directory);
}

const bridgeArchive = join(tarballsDirectory, `pcb-kicad-ipc-bridge-${version}.tar.gz`);
run(
  'python3',
  ['tools/release/build-bridge-archive.py', 'tools/kicad-ipc-bridge', bridgeArchive, version],
  root,
);

const sbom = execFileSync('npm', ['sbom', '--sbom-format', 'spdx', '--omit', 'dev'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
});
const sbomDocument = JSON.parse(sbom);
sbomDocument.documentNamespace = `https://github.com/whitechart-studio/PCB-Design-AI-/sbom/${revision}/${version}`;
sbomDocument.creationInfo.created = new Date(revisionTime).toISOString();
await writeFile(join(output, 'sbom.spdx.json'), `${JSON.stringify(sbomDocument, null, 2)}\n`);

const subjects = await artifactSubjects([
  ...(await files(tarballsDirectory)),
  join(output, 'sbom.spdx.json'),
]);
const provenance = {
  _type: 'https://in-toto.io/Statement/v1',
  subject: subjects.map((item) => ({ name: item.path, digest: { sha256: item.sha256 } })),
  predicateType: 'https://slsa.dev/provenance/v1',
  predicate: {
    buildDefinition: {
      buildType: 'https://github.com/whitechart-studio/PCB-Design-AI-/build-types/distribution/v1',
      externalParameters: { version },
      resolvedDependencies: [{ uri: repository, digest: { gitCommit: revision } }],
    },
    runDetails: {
      builder: {
        id: process.env['GITHUB_ACTIONS'] ? 'https://github.com/actions/runner' : 'local-dry-run',
      },
    },
  },
};
await writeFile(join(output, 'provenance.intoto.jsonl'), `${JSON.stringify(provenance)}\n`);
const checksummedArtifacts = await artifactSubjects([
  ...(await files(tarballsDirectory)),
  join(output, 'sbom.spdx.json'),
  join(output, 'provenance.intoto.jsonl'),
]);
await writeFile(
  join(output, 'checksums.sha256'),
  `${checksummedArtifacts.map((item) => `${item.sha256}  ${item.path}`).join('\n')}\n`,
);
const releaseManifest = {
  schemaVersion: '1.0',
  version,
  revision,
  packages: products.map((product) => ({ name: product.name, binary: product.binary })),
  artifacts: await artifactSubjects([
    ...(await files(tarballsDirectory)),
    join(output, 'sbom.spdx.json'),
    join(output, 'checksums.sha256'),
    join(output, 'provenance.intoto.jsonl'),
  ]),
};
await writeFile(
  join(output, 'release-manifest.json'),
  `${JSON.stringify(releaseManifest, null, 2)}\n`,
);
process.stdout.write(
  `Built ${releaseManifest.artifacts.length} distribution artifacts for ${version}.\n`,
);

function normalizedVersion(value) {
  const version = String(value).replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version))
    throw new Error(`Invalid release version: ${value}`);
  return version;
}
function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, npm_config_cache: join(output, '.npm-cache') },
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} failed: ${(result.stderr || result.stdout).trim()}`);
}
async function files(directory) {
  return (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(directory, entry.name));
}
async function artifactSubjects(paths) {
  return Promise.all(
    paths.sort().map(async (path) => {
      const data = await readFile(path);
      return {
        path: path
          .slice(output.length + 1)
          .split('\\')
          .join('/'),
        bytes: data.length,
        sha256: createHash('sha256').update(data).digest('hex'),
      };
    }),
  );
}
function packageReadme(product) {
  return `# ${product.name}\n\n${product.description}.\n\nInstall with \`npm install --global ${product.name}\`. The packaged executable is self-contained and supports Node.js 20.12 or newer. Live KiCad IPC additionally requires the separately packaged \`pcb-kicad-ipc-bridge\` and KiCad's authenticated API environment.\n`;
}
