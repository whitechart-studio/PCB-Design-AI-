import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '../..');
const evidence = resolve(root, 'artifacts/e2e/kicad');
const uid = process.getuid ? process.getuid() : 1000;
const gid = process.getgid ? process.getgid() : 1000;
const containerHome = `/tmp/pcb-e2e-home-${uid}`;
await rm(evidence, { recursive: true, force: true });
await mkdir(evidence, { recursive: true });
const generatedSchematic = resolve(evidence, 'generated-schematic');
await mkdir(generatedSchematic, { recursive: true });
const schematicGeneration = spawnSync(
  process.execPath,
  [
    'apps/cli/dist/main.js',
    'schematic',
    'write-kicad',
    'examples/schematic/esp32-s3-usb-ti-power.v1.yaml',
    '--out',
    generatedSchematic,
  ],
  { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
);
await writeFile(
  resolve(evidence, 'schematic-generation.stdout.log'),
  schematicGeneration.stdout ?? '',
);
await writeFile(
  resolve(evidence, 'schematic-generation.stderr.log'),
  schematicGeneration.stderr ?? '',
);
if (schematicGeneration.error) throw schematicGeneration.error;
if (schematicGeneration.status !== 0)
  throw new Error(`Schematic generation failed with exit code ${schematicGeneration.status}.`);
const generatedTiSchematic = resolve(evidence, 'generated-ti-schematic');
await mkdir(generatedTiSchematic, { recursive: true });
const tiSchematicGeneration = spawnSync(
  process.execPath,
  [
    'apps/cli/dist/main.js',
    'schematic',
    'write-kicad',
    'examples/schematic/ti-half-bridge-dual-channel.v1.yaml',
    '--out',
    generatedTiSchematic,
  ],
  { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
);
await writeFile(
  resolve(evidence, 'ti-schematic-generation.stdout.log'),
  tiSchematicGeneration.stdout ?? '',
);
await writeFile(
  resolve(evidence, 'ti-schematic-generation.stderr.log'),
  tiSchematicGeneration.stderr ?? '',
);
if (tiSchematicGeneration.error) throw tiSchematicGeneration.error;
if (tiSchematicGeneration.status !== 0)
  throw new Error(`TI schematic generation failed with exit code ${tiSchematicGeneration.status}.`);
const cleanBoard = await readFile(
  resolve(root, 'fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb'),
  'utf8',
);
const invalidBoard = cleanBoard
  .replace('(net 1 "GND")', '(net 1 "GND")\n  (net 2 "INTENTIONAL_DRC_SHORT")')
  .replace(
    '(segment (start 50 40) (end 55 40) (width 0.25) (layer "F.Cu") (net 1)',
    '(segment (start 52 35) (end 52 45) (width 0.25) (layer "F.Cu") (net 2) (uuid "20000000-0000-0000-0000-000000000020"))\n  (segment (start 50 40) (end 55 40) (width 0.25) (layer "F.Cu") (net 1)',
  );
if (invalidBoard === cleanBoard) throw new Error('Unable to construct the negative DRC fixture.');
await writeFile(resolve(evidence, 'intentional-drc-failure.kicad_pcb'), invalidBoard);

const command = [
  'set -eu',
  `mkdir -p /evidence/gerbers /evidence/drill /evidence/generated-schematic/svg /evidence/generated-ti-schematic/svg ${containerHome}/.config ${containerHome}/.cache ${containerHome}/.local`,
  'kicad-cli version > /evidence/version.txt',
  'kicad-cli sch export pdf /evidence/generated-schematic/esp32_s3_usb_ti_power.kicad_sch --output /evidence/generated-schematic/esp32_s3_usb_ti_power.pdf',
  'kicad-cli sch export svg /evidence/generated-schematic/esp32_s3_usb_ti_power.kicad_sch --output /evidence/generated-schematic/svg',
  'if command -v pdftoppm >/dev/null 2>&1; then pdftoppm -png -r 150 /evidence/generated-schematic/esp32_s3_usb_ti_power.pdf /evidence/generated-schematic/page; fi',
  'kicad-cli sch erc --format json --output /evidence/generated-schematic/erc.json /evidence/generated-schematic/esp32_s3_usb_ti_power.kicad_sch',
  'kicad-cli sch export pdf /evidence/generated-ti-schematic/ti_dual_half_bridge.kicad_sch --output /evidence/generated-ti-schematic/ti_dual_half_bridge.pdf',
  'kicad-cli sch export svg /evidence/generated-ti-schematic/ti_dual_half_bridge.kicad_sch --output /evidence/generated-ti-schematic/svg',
  'if command -v pdftoppm >/dev/null 2>&1; then pdftoppm -png -r 150 /evidence/generated-ti-schematic/ti_dual_half_bridge.pdf /evidence/generated-ti-schematic/page; fi',
  'kicad-cli sch erc --format json --output /evidence/generated-ti-schematic/erc.json /evidence/generated-ti-schematic/ti_dual_half_bridge.kicad_sch',
  'kicad-cli pcb drc --format json --output /evidence/drc.json /workspace/fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb',
  'kicad-cli pcb drc --format json --output /evidence/invalid-drc.json /evidence/intentional-drc-failure.kicad_pcb',
  'kicad-cli sch erc --format json --output /evidence/erc.json /workspace/fixtures/kicad/9.0/hierarchical-schematic/conformance.kicad_sch',
  'kicad-cli pcb export gerbers --output /evidence/gerbers --layers F.Cu,In1.Cu,In2.Cu,B.Cu,F.Mask,B.Mask,F.Silkscreen,B.Silkscreen,Edge.Cuts /workspace/fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb',
  'kicad-cli pcb export drill --output /evidence/drill --format excellon --excellon-units mm --excellon-zeros-format decimal /workspace/fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb',
].join('\n');

const result = spawnSync(
  'docker',
  [
    'compose',
    '-f',
    'infra/docker/compose.yaml',
    'run',
    '--rm',
    '--volume',
    `${evidence}:/evidence`,
    '--env',
    `HOME=${containerHome}`,
    '--env',
    `XDG_CONFIG_HOME=${containerHome}/.config`,
    '--env',
    `XDG_CACHE_HOME=${containerHome}/.cache`,
    '--env',
    `XDG_DATA_HOME=${containerHome}/.local`,
    '--entrypoint',
    'sh',
    'kicad',
    '-ec',
    command,
  ],
  {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
    env: {
      ...process.env,
      LOCAL_UID: String(uid),
      LOCAL_GID: String(gid),
    },
  },
);
await writeFile(resolve(evidence, 'container.stdout.log'), result.stdout ?? '');
await writeFile(resolve(evidence, 'container.stderr.log'), result.stderr ?? '');
if (result.error) throw result.error;
if (result.status !== 0)
  throw new Error(`KiCad E2E container failed with exit code ${result.status}.`);
await ensurePng(
  resolve(evidence, 'generated-schematic/esp32_s3_usb_ti_power.pdf'),
  resolve(evidence, 'generated-schematic/page'),
);
await ensurePng(
  resolve(evidence, 'generated-ti-schematic/ti_dual_half_bridge.pdf'),
  resolve(evidence, 'generated-ti-schematic/page'),
);

const drc = JSON.parse(await readFile(resolve(evidence, 'drc.json'), 'utf8'));
if (!drc || typeof drc !== 'object') throw new Error('KiCad DRC did not produce a JSON object.');
for (const key of ['violations', 'unconnected_items', 'schematic_parity'])
  if (!Array.isArray(drc[key]) || drc[key].length !== 0)
    throw new Error(`Reference board failed KiCad DRC gate: ${key}.`);
const invalidDrc = JSON.parse(await readFile(resolve(evidence, 'invalid-drc.json'), 'utf8'));
if (!Array.isArray(invalidDrc.violations) || invalidDrc.violations.length === 0)
  throw new Error('Deliberately invalid board did not fail the real KiCad DRC gate.');
const erc = JSON.parse(await readFile(resolve(evidence, 'erc.json'), 'utf8'));
if (
  !erc ||
  typeof erc !== 'object' ||
  !Array.isArray(erc.sheets) ||
  erc.sheets.length === 0 ||
  erc.sheets.some((sheet) => !Array.isArray(sheet.violations) || sheet.violations.length !== 0)
)
  throw new Error('KiCad ERC did not produce a valid JSON report.');
const generatedSchematicErc = JSON.parse(
  await readFile(resolve(evidence, 'generated-schematic/erc.json'), 'utf8'),
);
if (!generatedSchematicErc || typeof generatedSchematicErc !== 'object')
  throw new Error('Generated schematic did not produce a KiCad ERC JSON report.');
const generatedTiSchematicErc = JSON.parse(
  await readFile(resolve(evidence, 'generated-ti-schematic/erc.json'), 'utf8'),
);
if (!generatedTiSchematicErc || typeof generatedTiSchematicErc !== 'object')
  throw new Error('TI schematic did not produce a KiCad ERC JSON report.');
const compatibilityPolicy = JSON.parse(
  await readFile(resolve(root, 'config/production-compatibility.v1.json'), 'utf8'),
);
const requiredKicad = compatibilityPolicy.kicad.required.find(
  (item) => item.mode === 'headless-container',
);
if (!requiredKicad) throw new Error('Production policy has no required headless KiCad runtime.');
const actualKicadVersion = (await readFile(resolve(evidence, 'version.txt'), 'utf8')).trim();
if (actualKicadVersion !== requiredKicad.version)
  throw new Error(
    `KiCad runtime drift: received ${actualKicadVersion}, expected ${requiredKicad.version}.`,
  );
const fixtureBaselines = await Promise.all(
  compatibilityPolicy.fixtureBaselines.map(async (baseline) => {
    const actual = createHash('sha256')
      .update(await readFile(resolve(root, baseline.path)))
      .digest('hex');
    return {
      path: baseline.path,
      expectedSha256: baseline.sha256,
      actualSha256: actual,
      status: actual === baseline.sha256 ? 'stable' : 'drifted',
    };
  }),
);
await writeFile(
  resolve(evidence, 'artifact-drift-report.json'),
  `${JSON.stringify(
    {
      schemaVersion: '1.0',
      policyVersion: compatibilityPolicy.policyVersion,
      status: fixtureBaselines.every((item) => item.status === 'stable') ? 'passed' : 'failed',
      fixtures: fixtureBaselines,
    },
    null,
    2,
  )}\n`,
);
if (fixtureBaselines.some((item) => item.status !== 'stable'))
  throw new Error('KiCad fixture drift differs from the approved compatibility baseline.');
await writeFile(
  resolve(evidence, 'compatibility-report.json'),
  `${JSON.stringify(
    {
      schemaVersion: '1.0',
      policyVersion: compatibilityPolicy.policyVersion,
      status: 'passed',
      kicadVersion: actualKicadVersion,
      image: requiredKicad.image,
      mode: 'headless-container',
      operations: ['erc', 'drc', 'pdf', 'svg', 'png', 'gerber', 'drill'].map((operation) => ({
        operation,
        status: 'passed',
      })),
      liveIpc: {
        status: process.env['KICAD_API_SOCKET'] ? 'available' : 'not-available',
        required: false,
        diagnostic: process.env['KICAD_API_SOCKET']
          ? 'Live IPC environment detected; dedicated desktop-runner tests may execute.'
          : 'Set authenticated KiCad IPC environment variables on a desktop runner.',
      },
    },
    null,
    2,
  )}\n`,
);
const files = await walk(evidence);
for (const required of ['version.txt', 'drc.json', 'invalid-drc.json', 'erc.json'])
  if (!files.some((file) => file.endsWith(required)))
    throw new Error(`Missing E2E evidence: ${required}`);
for (const required of [
  'generated-schematic/esp32_s3_usb_ti_power.kicad_sch',
  'generated-schematic/esp32_s3_usb_ti_power.pdf',
  'generated-schematic/erc.json',
])
  if (!files.some((file) => file.endsWith(required)))
    throw new Error(`Missing generated schematic evidence: ${required}`);
if (!files.some((file) => file.includes('/generated-schematic/svg/') && file.endsWith('.svg')))
  throw new Error('KiCad did not produce generated schematic SVG evidence.');
if (!files.some((file) => file.includes('/generated-schematic/page-') && file.endsWith('.png')))
  throw new Error('Poppler did not produce generated schematic PNG evidence.');
for (const required of [
  'generated-ti-schematic/ti_dual_half_bridge.kicad_sch',
  'generated-ti-schematic/ti_dual_half_bridge.pdf',
  'generated-ti-schematic/erc.json',
])
  if (!files.some((file) => file.endsWith(required)))
    throw new Error(`Missing TI schematic evidence: ${required}`);
if (!files.some((file) => file.includes('/generated-ti-schematic/svg/') && file.endsWith('.svg')))
  throw new Error('KiCad did not produce TI schematic SVG evidence.');
if (!files.some((file) => file.includes('/generated-ti-schematic/page-') && file.endsWith('.png')))
  throw new Error('Poppler did not produce TI schematic PNG evidence.');
if (!files.some((file) => file.includes('/gerbers/') && /\.(gbr|gtl|gbl|g\d+)$/i.test(file)))
  throw new Error('KiCad did not produce Gerber evidence.');
if (!files.some((file) => file.includes('/drill/') && /\.(drl|xln)$/i.test(file)))
  throw new Error('KiCad did not produce drill evidence.');

const artifacts = await Promise.all(
  files.sort().map(async (path) => {
    const data = await readFile(path);
    return {
      path: path.slice(evidence.length + 1),
      bytes: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
    };
  }),
);
await writeFile(
  resolve(evidence, 'manifest.json'),
  `${JSON.stringify({ schemaVersion: '1.0', runtime: requiredKicad.image, artifacts }, null, 2)}\n`,
);
process.stdout.write(`KiCad E2E passed with ${artifacts.length} evidence artifacts.\n`);

async function walk(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) result.push(...(await walk(path)));
    else if (entry.isFile() && (await stat(path)).size > 0) result.push(path);
  }
  return result;
}

async function ensurePng(pdf, prefix) {
  const directory = resolve(prefix, '..');
  const stem = prefix.slice(directory.length + 1);
  if (
    (await readdir(directory)).some((name) => name.startsWith(`${stem}-`) && name.endsWith('.png'))
  )
    return;
  const conversion = spawnSync('pdftoppm', ['-png', '-r', '150', pdf, prefix], {
    cwd: root,
    encoding: 'utf8',
  });
  if (conversion.error) throw conversion.error;
  if (conversion.status !== 0)
    throw new Error(`PDF-to-PNG fallback failed with exit code ${conversion.status}.`);
}
