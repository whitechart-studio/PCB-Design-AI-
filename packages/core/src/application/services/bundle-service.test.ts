import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { knowledgeBundleManifestSchema } from '@pcb/contracts';
import type {
  InstalledKnowledgeBundle,
  KnowledgeBundleLockfile,
  KnowledgeBundleManifest,
  KnowledgeBundleRegistry,
} from '@pcb/contracts';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import type { BundleStorePort } from '../ports/bundle-store-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { BundleService } from './bundle-service.js';

const manifest: KnowledgeBundleManifest = {
  schemaVersion: '1.0',
  id: 'bundle:test',
  name: 'Test Bundle',
  version: '1.0.0',
  description: 'Test schematic knowledge bundle.',
  domains: ['power'],
  trustState: 'reviewed',
  sources: [
    {
      id: 'source:ti-datasheet',
      kind: 'datasheet',
      title: 'TI regulator datasheet',
      version: 'Rev A',
      publisher: 'Texas Instruments',
      documentId: 'SLVS-DEMO',
      url: 'https://www.ti.com/lit/ds/symlink/demo.pdf',
      retrievedAt: '2026-07-13T00:00:00.000Z',
      license: 'TI public documentation',
      access: 'public',
      checksum: `sha256:${'b'.repeat(64)}`,
      trustState: 'reviewed',
    },
  ],
  components: [
    {
      id: 'component:tps-demo',
      name: 'TPS demo buck regulator',
      manufacturer: 'Texas Instruments',
      category: 'buck-regulator',
      sourceIds: ['source:ti-datasheet'],
      trustState: 'reviewed',
      maturity: 'equation-aware',
      pinRoles: {},
      supportCircuits: [],
      layoutCautions: [],
    },
  ],
  patterns: [
    {
      id: 'pattern:buck-regulator',
      name: 'Buck regulator',
      category: 'power-regulator',
      sourceIds: ['source:ti-datasheet'],
      trustState: 'reviewed',
      requiredSymbols: [
        {
          role: 'controller',
          category: 'buck-regulator',
          symbolIds: ['component:tps-demo'],
          requiredPinRoles: ['vin', 'ground', 'switch', 'feedback'],
          sourceIds: ['source:ti-datasheet'],
        },
      ],
      requiredNets: [
        {
          role: 'input-rail',
          name: 'VIN',
          required: true,
          sourceIds: ['source:ti-datasheet'],
        },
        {
          role: 'switch-node',
          name: 'SW',
          required: true,
          sourceIds: ['source:ti-datasheet'],
        },
        { role: 'feedback', name: 'FB', required: true, sourceIds: ['source:ti-datasheet'] },
      ],
      generatedComponents: [
        {
          role: 'input-capacitor',
          kind: 'capacitor',
          value: '10uF',
          count: 2,
          sourceIds: ['source:ti-datasheet'],
        },
        {
          role: 'feedback-divider',
          kind: 'resistor-pair',
          count: 1,
          sourceIds: ['source:ti-datasheet'],
        },
      ],
      placementHints: [
        {
          objectRole: 'input-capacitor',
          severity: 'warning',
          message: 'Place input capacitors close to VIN and GND pins.',
          sourceIds: ['source:ti-datasheet'],
        },
      ],
      validationRules: [
        {
          id: 'pattern-rule:buck-feedback-divider',
          kind: 'connectivity',
          severity: 'error',
          message: 'Feedback divider midpoint must connect only to FB and feedback passives.',
          sourceIds: ['source:ti-datasheet'],
        },
      ],
      drawingHints: {
        sheetName: 'Power',
        title: 'Buck Regulator',
        blockOrder: ['input', 'controller', 'switch-node', 'feedback', 'output'],
        alignRepeatedChannels: false,
      },
    },
  ],
  rules: [
    {
      id: 'rule:input-cap-close',
      name: 'Input capacitor close to VIN',
      kind: 'layout',
      sourceIds: ['source:ti-datasheet'],
      trustState: 'reviewed',
    },
  ],
  changelog: [],
};

const installed: InstalledKnowledgeBundle = {
  ...manifest,
  installedAt: '2026-07-13T00:00:00.000Z',
  manifestHash: `sha256:${'a'.repeat(64)}`,
};

async function loadBundleFixture(path: string): Promise<KnowledgeBundleManifest> {
  const document = parseDocument(await readFile(resolve(path), 'utf8'), {
    prettyErrors: true,
    uniqueKeys: true,
  });
  if (document.errors.length > 0) {
    throw new Error(document.errors.map((error) => error.message).join('; '));
  }
  return knowledgeBundleManifestSchema.parse(document.toJS());
}

class FakeDocuments implements StructuredDocumentPort {
  constructor(private readonly value: unknown) {}
  load(): Promise<unknown> {
    return Promise.resolve(this.value);
  }
}

class FakeStore implements BundleStorePort {
  installed: KnowledgeBundleManifest | undefined;
  bundles: InstalledKnowledgeBundle[] = [installed];
  install(input: KnowledgeBundleManifest): Promise<InstalledKnowledgeBundle> {
    this.installed = input;
    const bundle = {
      ...input,
      installedAt: '2026-07-13T00:00:00.000Z',
      manifestHash: `sha256:${(input.version === '1.1.0' ? 'c' : 'a').repeat(64)}`,
    } as InstalledKnowledgeBundle;
    this.bundles = [
      ...this.bundles.filter(
        (candidate) => candidate.id !== bundle.id || candidate.version !== bundle.version,
      ),
      bundle,
    ];
    return Promise.resolve(bundle);
  }
  registry(): Promise<KnowledgeBundleRegistry> {
    return Promise.resolve({ schemaVersion: '1.0', bundles: this.bundles });
  }
  lock(): Promise<KnowledgeBundleLockfile> {
    return Promise.resolve({
      schemaVersion: '1.0',
      lockedAt: '2026-07-13T00:00:00.000Z',
      bundles: [
        {
          id: installed.id,
          name: installed.name,
          version: installed.version,
          manifestHash: installed.manifestHash,
          trustState: installed.trustState,
          domains: installed.domains,
        },
      ],
    });
  }
}

describe('BundleService', () => {
  it('validates bundle manifests before installation', async () => {
    const store = new FakeStore();
    await expect(
      new BundleService(new FakeDocuments(manifest), store).install('bundle.yaml'),
    ).resolves.toMatchObject({ id: 'bundle:test' });
    expect(store.installed).toMatchObject({ id: 'bundle:test', trustState: 'reviewed' });
  });

  it('rejects invalid bundle manifests before storage', async () => {
    const store = new FakeStore();
    await expect(
      new BundleService(new FakeDocuments({ ...manifest, domains: [] }), store).install(
        'bundle.yaml',
      ),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(store.installed).toBeUndefined();
  });

  it('inspects installed bundles and reports unknown IDs', async () => {
    const service = new BundleService(new FakeDocuments(manifest), new FakeStore());
    await expect(service.inspect('bundle:test')).resolves.toMatchObject({ id: 'bundle:test' });
    await expect(service.inspect('bundle:missing')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
  });

  it('returns reproducible lockfile fields from installed bundles', async () => {
    const lockfile = await new BundleService(new FakeDocuments(manifest), new FakeStore()).lock();
    expect(lockfile.bundles).toEqual([
      {
        id: 'bundle:test',
        name: 'Test Bundle',
        version: '1.0.0',
        manifestHash: installed.manifestHash,
        trustState: 'reviewed',
        domains: ['power'],
      },
    ]);
  });

  it('lists governed TI-style source records and their citations', async () => {
    const report = await new BundleService(new FakeDocuments(manifest), new FakeStore()).sources(
      'bundle:test',
    );
    expect(report.sources[0]).toMatchObject({
      id: 'source:ti-datasheet',
      publisher: 'Texas Instruments',
      documentId: 'SLVS-DEMO',
      contentAddressed: true,
      citedBy: {
        components: ['component:tps-demo'],
        patterns: ['pattern:buck-regulator'],
        rules: ['rule:input-cap-close'],
      },
    });
  });

  it('inspects manufacturer schematic patterns with citation coverage and drawing hints', async () => {
    const report = await new BundleService(
      new FakeDocuments(manifest),
      new FakeStore(),
    ).inspectPattern('bundle:test', 'pattern:buck-regulator');
    expect(report).toMatchObject({
      schemaVersion: '1.0',
      bundle: { id: 'bundle:test', version: '1.0.0' },
      pattern: {
        id: 'pattern:buck-regulator',
        requiredSymbols: [
          {
            role: 'controller',
            requiredPinRoles: ['vin', 'ground', 'switch', 'feedback'],
          },
        ],
        drawingHints: { sheetName: 'Power', title: 'Buck Regulator' },
      },
      citationCoverage: {
        citedSourceIds: ['source:ti-datasheet'],
        missingSourceIds: [],
      },
      findings: [],
    });
    expect(report.pattern.generatedComponents).toEqual(
      expect.arrayContaining([expect.objectContaining({ role: 'input-capacitor', count: 2 })]),
    );
  });

  it('loads official manufacturer starter bundle patterns from the fixture', async () => {
    const manufacturerBundle = await loadBundleFixture(
      'fixtures/bundles/official-manufacturer-schematic-starter.v1.yaml',
    );
    const store = new FakeStore();
    const service = new BundleService(new FakeDocuments(manufacturerBundle), store);

    await expect(
      service.install('fixtures/bundles/official-manufacturer-schematic-starter.v1.yaml'),
    ).resolves.toMatchObject({
      id: 'bundle:official-manufacturer-schematic-starter',
      trustState: 'reviewed',
    });

    const tiPattern = await service.inspectPattern(
      'bundle:official-manufacturer-schematic-starter',
      'pattern:ti-lmg1210-half-bridge',
    );
    expect(tiPattern.citationCoverage.missingSourceIds).toEqual([]);
    expect(tiPattern.pattern.requiredSymbols).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'gate-driver',
          symbolIds: ['component:ti-lmg1210'],
          requiredPinRoles: [
            'vin',
            'ground',
            'high-side-output',
            'high-side-source',
            'low-side-output',
            'pwm-input',
          ],
        }),
      ]),
    );
    expect(tiPattern.pattern.generatedComponents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: 'bootstrap-capacitor' }),
        expect.objectContaining({ role: 'gate-resistors' }),
      ]),
    );
    expect(tiPattern.pattern.drawingHints).toMatchObject({
      sheetName: 'Power Stage',
      alignRepeatedChannels: true,
    });

    const microchipPattern = await service.inspectPattern(
      'bundle:official-manufacturer-schematic-starter',
      'pattern:microchip-mcp73831-single-cell-charger',
    );
    expect(microchipPattern.citationCoverage.missingSourceIds).toEqual([]);
    expect(microchipPattern.pattern.generatedComponents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: 'charge-current-program-resistor' }),
        expect.objectContaining({ role: 'status-led' }),
      ]),
    );
  });

  it('diffs non-breaking bundle updates without installing by default', async () => {
    const updated: KnowledgeBundleManifest = {
      ...manifest,
      version: '1.1.0',
      sources: [{ ...manifest.sources[0]!, version: 'Rev B' }],
      components: [
        ...manifest.components,
        {
          id: 'component:tps-alt',
          name: 'TPS alternate buck regulator',
          sourceIds: ['source:ti-datasheet'],
          trustState: 'reviewed',
          maturity: 'equation-aware',
          pinRoles: {},
          supportCircuits: [],
          layoutCautions: [],
        },
      ],
      changelog: [
        {
          version: '1.1.0',
          summary: 'Add alternate regulator metadata.',
          breaking: false,
          sourceIds: ['source:ti-datasheet'],
        },
      ],
    };
    const store = new FakeStore();
    const report = await new BundleService(new FakeDocuments(updated), store).update('bundle.yaml');
    expect(report.installed).toBe(false);
    expect(store.installed).toBeUndefined();
    expect(report.diff.breaking).toBe(false);
    expect(report.diff.changes.components).toMatchObject([
      { id: 'component:tps-alt', status: 'added', breaking: false },
    ]);
  });

  it('reports breaking bundle diffs and affected schematic intents', async () => {
    const updatedInstalled: InstalledKnowledgeBundle = {
      ...installed,
      version: '1.1.0',
      manifestHash: `sha256:${'c'.repeat(64)}`,
      sources: [{ ...installed.sources[0]!, checksum: `sha256:${'d'.repeat(64)}` }],
      components: [],
    };
    const store = new FakeStore();
    store.bundles = [installed, updatedInstalled];
    const service = new BundleService(
      new FakeDocuments({
        schemaVersion: '1.0',
        id: 'intent:demo',
        components: [{ componentId: 'component:tps-demo' }],
        supportCircuits: [{ kind: 'buck-regulator' }],
      }),
      store,
    );
    await expect(service.diff('bundle:test@1.0.0', 'bundle:test@1.1.0')).resolves.toMatchObject({
      breaking: true,
      changes: {
        sources: [{ id: 'source:ti-datasheet', status: 'changed', breaking: true }],
        components: [{ id: 'component:tps-demo', status: 'removed', breaking: true }],
      },
    });
    await expect(service.impact('bundle:test@1.0.0', 'intent.yaml')).resolves.toMatchObject({
      affectedComponentIds: ['component:tps-demo'],
      affectedPatternIds: ['pattern:buck-regulator'],
      affectedSourceIds: ['source:ti-datasheet'],
      affectedIntentIds: ['intent:demo'],
    });
  });

  it('blocks production-approved bundles with unsupported or missing source evidence', async () => {
    const service = new BundleService(
      new FakeDocuments({
        ...manifest,
        trustState: 'production-approved',
        sources: [{ ...manifest.sources[0]!, checksum: undefined }],
      }),
      new FakeStore(),
    );
    await expect(service.install('bundle.yaml')).rejects.toMatchObject({
      code: 'ENGINEERING_VALIDATION_FAILED',
    });

    await expect(
      new BundleService(
        new FakeDocuments({
          ...manifest,
          components: [{ ...manifest.components[0]!, sourceIds: ['source:missing'] }],
        }),
        new FakeStore(),
      ).install('bundle.yaml'),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });

    await expect(
      new BundleService(
        new FakeDocuments({
          ...manifest,
          patterns: [
            {
              ...manifest.patterns[0]!,
              validationRules: [
                {
                  ...manifest.patterns[0]!.validationRules[0]!,
                  sourceIds: ['source:missing'],
                },
              ],
            },
          ],
        }),
        new FakeStore(),
      ).install('bundle.yaml'),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
  });
});
