import { describe, expect, it } from 'vitest';
import type {
  InstalledKnowledgeBundle,
  KnowledgeBundleLockfile,
  KnowledgeBundleManifest,
  KnowledgeBundleRegistry,
  SchematicIntent,
} from '@pcb/contracts';
import type { BundleStorePort } from '../ports/bundle-store-port.js';
import type { ExclusiveAssetWriterPort } from '../ports/asset-writer-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { BundleService } from './bundle-service.js';
import { SchematicQaService } from './schematic-qa-service.js';

const fingerprint = `sha256:${'a'.repeat(64)}`;
const asset = (assetId: string) => ({
  assetId,
  revision: '1',
  fingerprint,
  validationManifestId: `manifest:${assetId}`,
});

const bundle: KnowledgeBundleManifest = {
  schemaVersion: '1.0',
  id: 'bundle:qa-ti',
  name: 'QA TI Bundle',
  version: '2026.07.23',
  description: 'TI schematic QA test bundle.',
  domains: ['power-stage'],
  trustState: 'reviewed',
  sources: [
    {
      id: 'source:ti-lmg1210',
      kind: 'datasheet',
      title: 'LMG1210 datasheet',
      version: 'Rev D',
      publisher: 'Texas Instruments',
      documentId: 'LMG1210',
      url: 'https://www.ti.com/product/LMG1210',
      license: 'TI public documentation',
      access: 'public',
      trustState: 'reviewed',
    },
  ],
  components: [
    {
      id: 'component:ti-lmg1210',
      name: 'LMG1210 half-bridge gate driver',
      manufacturer: 'Texas Instruments',
      category: 'half-bridge-gate-driver',
      sourceIds: ['source:ti-lmg1210'],
      trustState: 'reviewed',
      maturity: 'layout-aware',
      pinRoles: {
        vin: ['VDD', 'VIN'],
        ground: ['GND', 'VSS'],
        bootstrap: ['HB', 'BST'],
        'high-side-output': ['HO'],
        'high-side-source': ['HS'],
        'low-side-output': ['LO'],
        'pwm-input': ['HI', 'PWM'],
      },
      supportCircuits: [
        {
          kind: 'half-bridge-gate-driver',
          sourceIds: ['source:ti-lmg1210'],
          requiredPinRoles: [
            'vin',
            'ground',
            'high-side-output',
            'high-side-source',
            'low-side-output',
            'pwm-input',
          ],
          optionalPinRoles: ['bootstrap'],
        },
      ],
      layoutCautions: [],
    },
  ],
  patterns: [
    {
      id: 'pattern:ti-lmg1210-half-bridge',
      name: 'TI LMG1210 half bridge',
      category: 'power-stage',
      sourceIds: ['source:ti-lmg1210'],
      trustState: 'reviewed',
      requiredSymbols: [
        {
          role: 'gate-driver',
          category: 'half-bridge-gate-driver',
          symbolIds: ['component:ti-lmg1210'],
          requiredPinRoles: [
            'vin',
            'ground',
            'high-side-output',
            'high-side-source',
            'low-side-output',
            'pwm-input',
          ],
          sourceIds: ['source:ti-lmg1210'],
        },
        {
          role: 'high-side-switch',
          category: 'n-channel-fet',
          symbolIds: [],
          requiredPinRoles: ['gate', 'drain', 'source'],
          sourceIds: ['source:ti-lmg1210'],
        },
        {
          role: 'low-side-switch',
          category: 'n-channel-fet',
          symbolIds: [],
          requiredPinRoles: ['gate', 'drain', 'source'],
          sourceIds: ['source:ti-lmg1210'],
        },
      ],
      requiredNets: [
        { role: 'bus-input', name: 'VIN', required: true, sourceIds: ['source:ti-lmg1210'] },
        { role: 'switch-node', name: 'HS', required: true, sourceIds: ['source:ti-lmg1210'] },
        { role: 'high-gate', name: 'HO', required: true, sourceIds: ['source:ti-lmg1210'] },
        { role: 'low-gate', name: 'LO', required: true, sourceIds: ['source:ti-lmg1210'] },
        { role: 'control-input', name: 'PWM', required: true, sourceIds: ['source:ti-lmg1210'] },
      ],
      generatedComponents: [
        {
          role: 'bootstrap-capacitor',
          kind: 'capacitor',
          count: 1,
          sourceIds: ['source:ti-lmg1210'],
        },
        {
          role: 'bootstrap-diode',
          kind: 'diode',
          count: 1,
          sourceIds: ['source:ti-lmg1210'],
        },
        {
          role: 'gate-resistors',
          kind: 'resistor-pair',
          value: '0R',
          count: 1,
          sourceIds: ['source:ti-lmg1210'],
        },
        {
          role: 'output-filter',
          kind: 'inductor-capacitor',
          count: 1,
          sourceIds: ['source:ti-lmg1210'],
        },
      ],
      placementHints: [],
      validationRules: [
        {
          id: 'rule:ti-lmg1210-bootstrap-return',
          kind: 'connectivity',
          severity: 'error',
          message: 'Bootstrap capacitor must return to HS.',
          sourceIds: ['source:ti-lmg1210'],
        },
      ],
    },
  ],
  rules: [],
  changelog: [],
};

const installed: InstalledKnowledgeBundle = {
  ...bundle,
  installedAt: '2026-07-23T00:00:00.000Z',
  manifestHash: `sha256:${'b'.repeat(64)}`,
};

class FakeDocuments implements StructuredDocumentPort {
  public constructor(private readonly value: unknown) {}
  public load(): Promise<unknown> {
    return Promise.resolve(this.value);
  }
}

class FakeStore implements BundleStorePort {
  public install(input: KnowledgeBundleManifest): Promise<InstalledKnowledgeBundle> {
    return Promise.resolve({
      ...input,
      installedAt: '2026-07-23T00:00:00.000Z',
      manifestHash: `sha256:${'c'.repeat(64)}`,
    });
  }

  public registry(): Promise<KnowledgeBundleRegistry> {
    return Promise.resolve({ schemaVersion: '1.0', bundles: [installed] });
  }

  public lock(): Promise<KnowledgeBundleLockfile> {
    return Promise.resolve({
      schemaVersion: '1.0',
      lockedAt: '2026-07-23T00:00:00.000Z',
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

class FakeWriter implements ExclusiveAssetWriterPort {
  public readonly files = new Map<string, string>();

  public writeTextExclusive(path: string, content: string): Promise<void> {
    this.files.set(path, content);
    return Promise.resolve();
  }
}

function service(intent: SchematicIntent, writer?: ExclusiveAssetWriterPort): SchematicQaService {
  return new SchematicQaService(
    new FakeDocuments(intent),
    new BundleService(new FakeDocuments(bundle), new FakeStore()),
    writer,
  );
}

function intent(bootstrapReturnNetId: string): SchematicIntent {
  const nets = [
    { id: 'net:vin', name: 'VIN', domain: 'power' as const, required: true },
    { id: 'net:gnd', name: 'GND', domain: 'ground' as const, required: true },
    { id: 'net:hb', name: 'HB', domain: 'power' as const, required: true },
    { id: 'net:hs', name: 'HS', domain: 'power' as const, required: true },
    { id: 'net:ho', name: 'HO', domain: 'signal' as const, required: true },
    { id: 'net:hgate', name: 'HGate', domain: 'signal' as const, required: true },
    { id: 'net:lo', name: 'LO', domain: 'signal' as const, required: true },
    { id: 'net:lgate', name: 'LGate', domain: 'signal' as const, required: true },
    { id: 'net:pwm', name: 'PWM', domain: 'signal' as const, required: true },
    { id: 'net:vout', name: 'VOUT', domain: 'power' as const, required: true },
  ].map((net) => ({ ...net, requirementIds: [], evidenceIds: [] }));
  return {
    schemaVersion: '1.0',
    id: 'intent:qa-lmg1210',
    title: 'QA LMG1210 half bridge',
    unallocatedRequirementIds: [],
    sheets: [
      {
        id: 'sheet:root',
        name: 'Power',
        file: 'main.kicad_sch',
        requirementIds: [],
        evidenceIds: [],
      },
    ],
    components: [
      {
        id: 'component:u1',
        reference: 'U1',
        value: 'LMG1210',
        sheetId: 'sheet:root',
        componentId: 'component:ti-lmg1210',
        symbol: asset('symbol:lmg1210'),
        footprint: asset('footprint:lmg1210'),
        fields: { Role: 'gate-driver' },
        pins: [
          { number: '1', name: 'HB', electricalType: 'power_in', noConnect: false },
          { number: '2', name: 'HS', electricalType: 'power_in', noConnect: false },
          { number: '3', name: 'HO', electricalType: 'output', noConnect: false },
          { number: '4', name: 'LO', electricalType: 'output', noConnect: false },
          { number: '5', name: 'VDD', electricalType: 'power_in', noConnect: false },
          { number: '6', name: 'GND', electricalType: 'power_in', noConnect: false },
          { number: '7', name: 'HI', electricalType: 'input', noConnect: false },
        ],
        requirementIds: [],
        evidenceIds: [],
      },
      twoPin('component:cboot', 'C1', '470nF', 'bootstrap-capacitor', 'capacitor'),
      twoPin('component:dboot', 'D1', '100V', 'bootstrap-diode', 'diode'),
      twoPin('component:rh', 'R1', '0R', 'gate-resistors', 'resistor'),
      twoPin('component:rl', 'R2', '0R', 'gate-resistors', 'resistor'),
      {
        id: 'component:q1',
        reference: 'Q1',
        value: 'N-FET',
        sheetId: 'sheet:root',
        symbol: asset('symbol:nmos'),
        footprint: asset('footprint:nmos'),
        fields: { Role: 'high-side-switch' },
        pins: fetPins(),
        requirementIds: [],
        evidenceIds: [],
      },
      {
        id: 'component:q2',
        reference: 'Q2',
        value: 'N-FET',
        sheetId: 'sheet:root',
        symbol: asset('symbol:nmos'),
        footprint: asset('footprint:nmos'),
        fields: { Role: 'low-side-switch' },
        pins: fetPins(),
        requirementIds: [],
        evidenceIds: [],
      },
      twoPin('component:l1', 'L1', '10uH', 'output-filter', 'inductor'),
      twoPin('component:cout', 'C2', '4.7uF', 'output-filter', 'capacitor'),
    ],
    nets,
    connections: [
      connect('connection:vin', 'net:vin', [
        ['component:u1', '5'],
        ['component:q1', '2'],
        ['component:dboot', '1'],
      ]),
      connect('connection:gnd', 'net:gnd', [
        ['component:u1', '6'],
        ['component:q2', '3'],
        ['component:cout', '2'],
      ]),
      connect('connection:hb', 'net:hb', [
        ['component:u1', '1'],
        ['component:cboot', '1'],
        ['component:dboot', '2'],
      ]),
      connect('connection:hs', 'net:hs', [
        ['component:u1', '2'],
        ['component:q1', '3'],
        ['component:q2', '2'],
        ['component:l1', '1'],
      ]),
      connect('connection:cboot-return', bootstrapReturnNetId, [['component:cboot', '2']]),
      connect('connection:ho', 'net:ho', [
        ['component:u1', '3'],
        ['component:rh', '1'],
      ]),
      connect('connection:hgate', 'net:hgate', [
        ['component:rh', '2'],
        ['component:q1', '1'],
      ]),
      connect('connection:lo', 'net:lo', [
        ['component:u1', '4'],
        ['component:rl', '1'],
      ]),
      connect('connection:lgate', 'net:lgate', [
        ['component:rl', '2'],
        ['component:q2', '1'],
      ]),
      connect('connection:pwm', 'net:pwm', [['component:u1', '7']]),
      connect('connection:vout', 'net:vout', [
        ['component:l1', '2'],
        ['component:cout', '1'],
      ]),
    ],
    supportCircuits: [],
    layoutHints: [],
    approvalGates: [],
  };
}

function twoPin(
  id: string,
  reference: string,
  value: string,
  role: string,
  kind: string,
): SchematicIntent['components'][number] {
  return {
    id,
    reference,
    value,
    sheetId: 'sheet:root',
    symbol: asset(`symbol:${kind}`),
    footprint: asset(`footprint:${kind}`),
    fields: { Role: role, Kind: kind },
    pins: [
      { number: '1', name: '1', electricalType: 'passive', noConnect: false },
      { number: '2', name: '2', electricalType: 'passive', noConnect: false },
    ],
    requirementIds: [],
    evidenceIds: [],
  };
}

function fetPins(): SchematicIntent['components'][number]['pins'] {
  return [
    { number: '1', name: 'G', role: 'gate', electricalType: 'input', noConnect: false },
    { number: '2', name: 'D', role: 'drain', electricalType: 'passive', noConnect: false },
    { number: '3', name: 'S', role: 'source', electricalType: 'passive', noConnect: false },
  ];
}

function connect(
  id: string,
  netId: string,
  endpoints: string[][],
): SchematicIntent['connections'][number] {
  return {
    id,
    netId,
    endpoints: endpoints.map(([componentId, pinNumber]) => ({
      componentId: componentId!,
      pinNumber: pinNumber!,
    })),
    requirementIds: [],
    evidenceIds: [],
  };
}

describe('SchematicQaService', () => {
  it('analyzes bundle-backed pin connections and finds an LMG1210 bootstrap return error', async () => {
    const report = await service(intent('net:gnd')).analyze('intent.yaml', {
      bundleRef: 'bundle:qa-ti',
      patternId: 'pattern:ti-lmg1210-half-bridge',
    });
    expect(report.status).toBe('blocked');
    expect(report.checks.bundlePatternLoaded).toBe(true);
    expect(report.pinConnections).toContainEqual(
      expect.objectContaining({
        reference: 'U1',
        pinName: 'HB',
        role: 'bootstrap',
        netName: 'HB',
      }),
    );
    expect(report.findings).toContainEqual(
      expect.objectContaining({ code: 'SCH_QA_LMG1210_BOOTSTRAP_CAP_MISSING' }),
    );
  });

  it('creates approval-required repair proposals without mutating the intent', async () => {
    const report = await service(intent('net:gnd')).propose('intent.yaml', {
      bundleRef: 'bundle:qa-ti',
      patternId: 'pattern:ti-lmg1210-half-bridge',
    });
    expect(report.status).toBe('proposals-ready');
    expect(report.proposals).toContainEqual(
      expect.objectContaining({
        findingCode: 'SCH_QA_LMG1210_BOOTSTRAP_CAP_MISSING',
        requiresApproval: true,
        operations: [
          expect.objectContaining({
            kind: 'connect-pin',
            componentId: 'component:cboot',
            pinNumber: '2',
            netId: 'net:hs',
          }),
        ],
      }),
    );
  });

  it('passes the same half bridge once the bootstrap capacitor returns to HS', async () => {
    const report = await service(intent('net:hs')).analyze('intent.yaml', {
      bundleRef: 'bundle:qa-ti',
      patternId: 'pattern:ti-lmg1210-half-bridge',
    });
    expect(report.status).toBe('passed');
    expect(report.findings).toEqual([]);
  });

  it('previews a deterministic connection repair and validates the repaired intent', async () => {
    const source = intent('net:gnd');
    const report = await service(source).previewRepairs('intent.json', {
      outputPath: 'artifacts/repaired-intent.json',
      proposalIds: ['proposal:component-u1:bootstrap-cap'],
      bundleRef: 'bundle:qa-ti',
      patternId: 'pattern:ti-lmg1210-half-bridge',
    });
    expect(report).toMatchObject({
      status: 'ready',
      approvalRequired: true,
      selectedProposalIds: ['proposal:component-u1:bootstrap-cap'],
      qa: {
        beforeStatus: 'blocked',
        afterStatus: 'passed',
        beforeErrors: 1,
        afterErrors: 0,
      },
    });
    expect(report.planHash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(report.qa.resolvedFindingCodes).toContain('SCH_QA_LMG1210_BOOTSTRAP_CAP_MISSING');
    expect(
      source.connections.find((connection) => connection.id === 'connection:cboot-return')?.netId,
    ).toBe('net:gnd');
  });

  it('writes only the exactly approved repaired intent and returns audit hashes', async () => {
    const writer = new FakeWriter();
    const subject = service(intent('net:gnd'), writer);
    const options = {
      outputPath: 'artifacts/repaired-intent.json',
      proposalIds: ['proposal:component-u1:bootstrap-cap'],
      bundleRef: 'bundle:qa-ti',
      patternId: 'pattern:ti-lmg1210-half-bridge',
    };
    const preview = await subject.previewRepairs('intent.json', options);

    await expect(
      subject.applyRepairs('intent.json', options, {
        planHash: `sha256:${'0'.repeat(64)}`,
        approvedBy: 'reviewer',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(writer.files.size).toBe(0);

    const result = await subject.applyRepairs('intent.json', options, {
      planHash: preview.planHash,
      approvedBy: 'reviewer',
    });
    expect(result).toMatchObject({
      status: 'written',
      approvedBy: 'reviewer',
      outputHash: preview.proposedHash,
      qa: { afterStatus: 'passed' },
    });
    expect(result.auditHash).toMatch(/^sha256:[a-f0-9]{64}$/);
    const repaired = JSON.parse(writer.files.get(options.outputPath)!) as SchematicIntent;
    expect(
      repaired.connections
        .filter((connection) => connection.netId === 'net:hs')
        .flatMap((connection) => connection.endpoints),
    ).toContainEqual({ componentId: 'component:cboot', pinNumber: '2' });
    expect(
      repaired.connections
        .filter((connection) => connection.netId === 'net:gnd')
        .flatMap((connection) => connection.endpoints),
    ).not.toContainEqual({ componentId: 'component:cboot', pinNumber: '2' });
  });

  it('blocks component-creation proposals until governed assets and pins are resolved', async () => {
    const source = intent('net:gnd');
    source.components = source.components.filter((component) => component.id !== 'component:cboot');
    source.connections = source.connections
      .map((connection) => ({
        ...connection,
        endpoints: connection.endpoints.filter(
          (endpoint) => endpoint.componentId !== 'component:cboot',
        ),
      }))
      .filter((connection) => connection.endpoints.length > 0);
    const report = await service(source).previewRepairs('intent.json', {
      outputPath: 'artifacts/repaired-intent.json',
      proposalIds: ['proposal:component-u1:bootstrap-cap'],
      bundleRef: 'bundle:qa-ti',
      patternId: 'pattern:ti-lmg1210-half-bridge',
    });
    expect(report.status).toBe('blocked');
    expect(report.blockers).toContainEqual(
      expect.objectContaining({ code: 'SCH_QA_REPAIR_COMPONENT_ASSETS_REQUIRED' }),
    );
  });
});
