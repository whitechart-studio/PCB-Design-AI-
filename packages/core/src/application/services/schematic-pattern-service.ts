import {
  schematicPatternDraftResultSchema,
  type BuckRegulatorEquationResult,
  type SchematicIntent,
  type SchematicPatternDraftResult,
  type SchematicPatternSummary,
  type SupportCircuitRequirement,
  type SymbolCatalogRecord,
} from '@pcb/contracts';
import type { SchematicKnowledgeStorePort } from '../ports/schematic-knowledge-store-port.js';
import { PcbError } from '../../domain/errors.js';
import { SchematicResolverService } from './schematic-resolver-service.js';
import { validateSchematicIntent } from './schematic-intent-service.js';
import { PowerDesignEngine } from './power-design-engine.js';

export type DraftPatternInput = {
  pattern: string;
  target: string;
  rail?: string;
  value?: string;
  vin?: string;
  vinMax?: string;
  vout?: string;
  iout?: string;
  frequency?: string;
  rippleCurrent?: string;
  rippleVoltage?: string;
  feedbackReference?: string;
};

type PullupPatternInput = Required<
  Pick<DraftPatternInput, 'pattern' | 'target' | 'rail' | 'value'>
>;

const patternSummaries: SchematicPatternSummary[] = [
  {
    id: 'pull-up',
    name: 'Pull-up resistor',
    description: 'Bias one target pin to a power rail through a resistor.',
    requiredOptions: ['target', 'rail', 'value'],
  },
  {
    id: 'pull-down',
    name: 'Pull-down resistor',
    description: 'Bias one target pin to ground through a resistor.',
    requiredOptions: ['target', 'value'],
  },
  {
    id: 'decoupling',
    name: 'Decoupling capacitor',
    description: 'Connect a capacitor between a supply rail and ground.',
    requiredOptions: ['target', 'rail', 'value'],
  },
  {
    id: 'reset-button',
    name: 'Reset button',
    description: 'Connect a normally-open switch from a reset node to ground.',
    requiredOptions: ['target'],
  },
  {
    id: 'led-indicator',
    name: 'LED indicator',
    description: 'Connect an LED with a current-limiting resistor to a signal or rail.',
    requiredOptions: ['target', 'rail', 'value'],
  },
  {
    id: 'connector-breakout',
    name: 'Connector breakout',
    description: 'Expose named nets through a connector symbol.',
    requiredOptions: ['target'],
  },
  {
    id: 'buck-regulator',
    name: 'Buck regulator',
    description:
      'Draft a TI-style buck regulator with input/output capacitors, inductor, feedback divider, optional enable and bootstrap handling.',
    requiredOptions: ['target', 'vin', 'vout', 'iout'],
  },
];

export class SchematicPatternService {
  constructor(private readonly store: SchematicKnowledgeStorePort) {}

  list(): { schemaVersion: '1.0'; patterns: SchematicPatternSummary[] } {
    return { schemaVersion: '1.0', patterns: patternSummaries };
  }

  explain(pattern: string): SchematicPatternSummary {
    const summary = patternSummaries.find((candidate) => candidate.id === pattern);
    if (!summary)
      throw new PcbError(
        'INVALID_REQUEST',
        `Unknown schematic pattern ${pattern}.`,
        'Run pcb schematic patterns list and choose a supported pattern.',
      );
    return summary;
  }

  async draft(input: DraftPatternInput): Promise<SchematicPatternDraftResult> {
    if (input.pattern === 'buck-regulator') return this.draftBuckRegulator(input);
    if (input.pattern !== 'pull-up')
      throw new PcbError(
        'INVALID_REQUEST',
        `Pattern ${input.pattern} does not support drafting yet.`,
        'Use pull-up or buck-regulator for supported draft flows.',
      );
    if (!input.rail || !input.value)
      throw new PcbError(
        'INVALID_REQUEST',
        'Pull-up draft requires --rail and --value.',
        'Provide a target pin, rail net, and resistor value.',
      );
    const catalog = await this.store.catalog();
    const resolvedTarget = await new SchematicResolverService(this.store).resolve(input.target);
    if (resolvedTarget.status !== 'resolved' || resolvedTarget.references[0]?.kind !== 'endpoint')
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        `Target ${input.target} did not resolve to exactly one endpoint.`,
        'Ingest the target symbol and use an exact symbol.pin reference.',
      );
    const target = resolvedTarget.references[0].candidates[0]!;
    const targetSymbol = catalog.symbols.find((symbol) => symbol.id === target.symbolId)!;
    const resistor = findSymbol(catalog.symbols, ['Device:R', 'R', 'resistor']);
    if (!resistor)
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        'Pull-up pattern requires an ingested resistor symbol.',
        'Run pcb kb ingest-symbols with a resistor symbol library before drafting the pattern.',
      );
    const intent = pullupIntent(
      { pattern: input.pattern, target: input.target, rail: input.rail, value: input.value },
      targetSymbol,
      target,
      resistor,
    );
    const findings = validateSchematicIntent(intent);
    return schematicPatternDraftResultSchema.parse({
      schemaVersion: '1.0',
      patternId: 'pull-up',
      intent,
      validation: {
        schemaVersion: '1.0',
        intentId: intent.id,
        valid: !findings.some((finding) => finding.severity === 'error'),
        findings,
      },
    });
  }

  private async draftBuckRegulator(input: DraftPatternInput): Promise<SchematicPatternDraftResult> {
    if (!input.vin || !input.vout || !input.iout)
      throw new PcbError(
        'INVALID_REQUEST',
        'Buck-regulator draft requires --vin, --vout, and --iout.',
        'Use values with explicit units, for example --vin 24V --vout 5V --iout 2A.',
      );
    const catalog = await this.store.catalog();
    const regulator = resolveSingleSymbol(catalog.symbols, input.target, 'buck-regulator target');
    const supportRequirement = (regulator.supportCircuits ?? []).find(
      (requirement) => requirement.kind === 'buck-regulator',
    );
    if (!supportRequirement || regulator.maturity !== 'equation-aware')
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        `Component ${regulator.libraryId} is not trusted for equation-aware buck-regulator drafting.`,
        'Install reviewed component intelligence with pin roles, buck support-circuit requirements, and source IDs.',
      );
    const missingRoles = supportRequirement.requiredPinRoles.filter(
      (role) => !pinByRole(regulator, role),
    );
    if (missingRoles.length > 0)
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        `Component ${regulator.libraryId} is missing required buck pin roles: ${missingRoles.join(', ')}.`,
        'Correct the component intelligence bundle before drafting the pattern.',
      );

    const sourceIds = [
      ...new Set([...supportRequirement.sourceIds, ...(regulator.sourceIds ?? [])]),
    ];
    const equations = new PowerDesignEngine().sizeBuckRegulator({
      sourceIds,
      vinMin: input.vin,
      vout: input.vout,
      iout: input.iout,
      ...(input.vinMax ? { vinMax: input.vinMax } : {}),
      ...(input.frequency ? { frequency: input.frequency } : {}),
      ...(input.rippleCurrent ? { rippleCurrent: input.rippleCurrent } : {}),
      ...(input.rippleVoltage ? { rippleVoltage: input.rippleVoltage } : {}),
      ...(input.feedbackReference ? { feedbackReference: input.feedbackReference } : {}),
    });
    const blockingFinding = equations.findings.find((finding) => finding.severity === 'error');
    if (blockingFinding)
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        blockingFinding.message,
        blockingFinding.remediation,
      );

    const passives = {
      resistor: requireSymbol(catalog.symbols, ['Device:R', 'R', 'resistor'], 'resistor'),
      capacitor: requireSymbol(catalog.symbols, ['Device:C', 'C', 'capacitor'], 'capacitor'),
      inductor: requireSymbol(catalog.symbols, ['Device:L', 'L', 'inductor'], 'inductor'),
    };
    const intent = buckRegulatorIntent(input, regulator, passives, equations, supportRequirement);
    const findings = validateSchematicIntent(intent);
    return schematicPatternDraftResultSchema.parse({
      schemaVersion: '1.0',
      patternId: 'buck-regulator',
      intent,
      validation: {
        schemaVersion: '1.0',
        intentId: intent.id,
        valid: !findings.some((finding) => finding.severity === 'error'),
        findings,
      },
    });
  }
}

function pullupIntent(
  input: PullupPatternInput,
  targetSymbol: SymbolCatalogRecord,
  target: { pinNumber: string; pinName: string; electricalType: string },
  resistor: SymbolCatalogRecord,
): SchematicIntent {
  const railId = `net:${slug(input.rail)}`;
  const targetNetId = `net:${slug(input.target.replace('.', '-'))}`;
  return {
    schemaVersion: '1.0',
    id: `intent:${slug(input.pattern)}:${slug(input.target)}:${slug(input.rail)}`,
    title: `${input.target} ${input.pattern} to ${input.rail}`,
    unallocatedRequirementIds: [],
    sheets: [
      {
        id: 'sheet:root',
        name: 'Root',
        file: 'main.kicad_sch',
        purpose: 'Generated support circuit draft',
        requirementIds: [],
        evidenceIds: [],
      },
    ],
    components: [
      {
        id: 'component:target',
        reference: 'U1',
        value: targetSymbol.name,
        sheetId: 'sheet:root',
        symbol: assetFromSymbol(targetSymbol),
        footprint: assetFromSymbol(targetSymbol, 'footprint'),
        fields: { KiCadSymbol: targetSymbol.libraryId },
        pins: [
          {
            number: target.pinNumber,
            name: target.pinName,
            electricalType: target.electricalType,
            requiredNetId: targetNetId,
            noConnect: false,
          },
        ],
        requirementIds: [],
        evidenceIds: [],
        rationale: 'Resolved target endpoint for generated support circuit.',
      },
      {
        id: 'component:r_pullup',
        reference: 'R1',
        value: input.value,
        sheetId: 'sheet:root',
        symbol: assetFromSymbol(resistor),
        footprint: assetFromSymbol(resistor, 'footprint'),
        fields: { KiCadSymbol: resistor.libraryId },
        pins: [
          {
            number: '1',
            name: 'A',
            electricalType: 'passive',
            requiredNetId: railId,
            noConnect: false,
          },
          {
            number: '2',
            name: 'B',
            electricalType: 'passive',
            requiredNetId: targetNetId,
            noConnect: false,
          },
        ],
        requirementIds: [],
        evidenceIds: [],
        rationale: `Generated ${input.value} pull-up resistor.`,
      },
    ],
    nets: [
      {
        id: railId,
        name: input.rail,
        domain: 'power',
        required: true,
        requirementIds: [],
        evidenceIds: [],
      },
      {
        id: targetNetId,
        name: `${targetSymbol.name}_${target.pinName || target.pinNumber}`,
        domain: 'reset',
        required: true,
        requirementIds: [],
        evidenceIds: [],
      },
    ],
    connections: [
      {
        id: 'connection:pullup-rail',
        netId: railId,
        endpoints: [{ componentId: 'component:r_pullup', pinNumber: '1' }],
        requirementIds: [],
        evidenceIds: [],
        rationale: 'Connect pull-up resistor to the selected rail.',
      },
      {
        id: 'connection:pullup-target',
        netId: targetNetId,
        endpoints: [
          { componentId: 'component:target', pinNumber: target.pinNumber },
          { componentId: 'component:r_pullup', pinNumber: '2' },
        ],
        requirementIds: [],
        evidenceIds: [],
        rationale: 'Connect pull-up resistor to the target endpoint.',
      },
    ],
    supportCircuits: [
      {
        id: 'support:pullup',
        kind: 'pull-up',
        sheetId: 'sheet:root',
        generatedComponentIds: ['component:r_pullup'],
        netIds: [railId, targetNetId],
        requirementIds: [],
        evidenceIds: [],
        rationale: 'Generated deterministic pull-up support circuit.',
      },
    ],
    layoutHints: [
      {
        id: 'layout:pullup-flow',
        kind: 'left-to-right-flow',
        objectIds: ['component:target', 'component:r_pullup', railId, targetNetId],
      },
    ],
    approvalGates: [
      {
        id: 'gate:intent-validation',
        check: 'intent validation',
        status: 'passed',
        findingIds: [],
      },
    ],
  };
}

function buckRegulatorIntent(
  input: DraftPatternInput,
  regulator: SymbolCatalogRecord,
  passives: {
    resistor: SymbolCatalogRecord;
    capacitor: SymbolCatalogRecord;
    inductor: SymbolCatalogRecord;
  },
  equations: BuckRegulatorEquationResult,
  supportRequirement: SupportCircuitRequirement,
): SchematicIntent {
  const nets = {
    vin: `net:${slug(input.vin!)}`,
    vout: `net:${slug(input.vout!)}`,
    ground: 'net:gnd',
    switch: 'net:sw',
    feedback: 'net:fb',
    bootstrap: 'net:boot',
  };
  const sourceIds = [...new Set([...supportRequirement.sourceIds, ...equations.sourceIds])];
  const vin = pinByRole(regulator, 'vin')!;
  const ground = pinByRole(regulator, 'ground')!;
  const sw = pinByRole(regulator, 'switch')!;
  const feedback = pinByRole(regulator, 'feedback')!;
  const enable = pinByRole(regulator, 'enable');
  const bootstrap = pinByRole(regulator, 'bootstrap');
  const generatedComponentIds = [
    'component:l1',
    'component:cin',
    'component:cout',
    'component:rfb_top',
    'component:rfb_bottom',
    ...(bootstrap ? ['component:cboot'] : []),
  ];
  return {
    schemaVersion: '1.0',
    id: `intent:buck-regulator:${slug(input.target)}:${slug(input.vout!)}`,
    title: `${regulator.name} buck regulator ${input.vin} to ${input.vout}`,
    unallocatedRequirementIds: [],
    sheets: [
      {
        id: 'sheet:root',
        name: 'Root',
        file: 'main.kicad_sch',
        purpose: 'Generated buck regulator support circuit draft',
        requirementIds: [],
        evidenceIds: sourceIds,
      },
    ],
    components: [
      componentFromSymbol(
        'component:regulator',
        'U1',
        regulator.name,
        regulator,
        [
          pinBinding(vin, nets.vin),
          pinBinding(ground, nets.ground),
          pinBinding(sw, nets.switch),
          pinBinding(feedback, nets.feedback),
          ...(enable ? [pinBinding(enable, nets.vin)] : []),
          ...(bootstrap ? [pinBinding(bootstrap, nets.bootstrap)] : []),
        ],
        {
          RequiredSupportCircuits: 'buck-regulator',
          EquationSet: equations.equationSetId,
          SourceIds: sourceIds.join(','),
        },
      ),
      twoPinComponent(
        'component:l1',
        'L1',
        equations.inductor.display,
        passives.inductor,
        nets.switch,
        nets.vout,
      ),
      twoPinComponent('component:cin', 'C1', '10uF', passives.capacitor, nets.vin, nets.ground),
      twoPinComponent(
        'component:cout',
        'C2',
        equations.outputCapacitance.display,
        passives.capacitor,
        nets.vout,
        nets.ground,
      ),
      twoPinComponent(
        'component:rfb_top',
        'R1',
        equations.feedbackTop.display,
        passives.resistor,
        nets.vout,
        nets.feedback,
      ),
      twoPinComponent(
        'component:rfb_bottom',
        'R2',
        equations.feedbackBottom.display,
        passives.resistor,
        nets.feedback,
        nets.ground,
      ),
      ...(bootstrap
        ? [
            twoPinComponent(
              'component:cboot',
              'C3',
              '100nF',
              passives.capacitor,
              nets.bootstrap,
              nets.switch,
            ),
          ]
        : []),
    ],
    nets: [
      net(nets.vin, input.vin!, 'power', sourceIds),
      net(nets.vout, input.vout!, 'power', sourceIds),
      net(nets.ground, 'GND', 'ground', sourceIds),
      net(nets.switch, 'SW', 'power', sourceIds),
      net(nets.feedback, 'FB', 'analog', sourceIds),
      ...(bootstrap ? [net(nets.bootstrap, 'BOOT', 'power', sourceIds)] : []),
    ],
    connections: [
      connection('connection:vin', nets.vin, [
        ['component:regulator', vin.number],
        ['component:cin', '1'],
        ...(enable ? [['component:regulator', enable.number] as const] : []),
      ]),
      connection('connection:gnd', nets.ground, [
        ['component:regulator', ground.number],
        ['component:cin', '2'],
        ['component:cout', '2'],
        ['component:rfb_bottom', '2'],
      ]),
      connection('connection:switch', nets.switch, [
        ['component:regulator', sw.number],
        ['component:l1', '1'],
        ...(bootstrap ? [['component:cboot', '2'] as const] : []),
      ]),
      connection('connection:vout', nets.vout, [
        ['component:l1', '2'],
        ['component:cout', '1'],
        ['component:rfb_top', '1'],
      ]),
      connection('connection:feedback', nets.feedback, [
        ['component:regulator', feedback.number],
        ['component:rfb_top', '2'],
        ['component:rfb_bottom', '1'],
      ]),
      ...(bootstrap
        ? [
            connection('connection:bootstrap', nets.bootstrap, [
              ['component:regulator', bootstrap.number],
              ['component:cboot', '1'],
            ]),
          ]
        : []),
    ],
    supportCircuits: [
      {
        id: 'support:buck-regulator',
        kind: 'buck-regulator',
        sheetId: 'sheet:root',
        generatedComponentIds,
        netIds: Object.values(nets).filter((netId) => netId !== nets.bootstrap || !!bootstrap),
        requirementIds: [],
        evidenceIds: sourceIds,
        rationale: `Generated deterministic buck support circuit using ${equations.equationSetId}.`,
      },
    ],
    layoutHints: [
      {
        id: 'layout:buck-power-loop',
        kind: 'relative-placement',
        objectIds: ['component:regulator', 'component:cin', 'component:l1', 'component:cout'],
      },
      ...(regulator.layoutCautions ?? []).map((caution) => ({
        id: `layout:${slug(caution.id)}`,
        kind: 'sheet-region' as const,
        objectIds: ['component:regulator'],
      })),
    ],
    approvalGates: [
      {
        id: 'gate:intent-validation',
        check: 'intent validation',
        status: 'passed',
        findingIds: [],
      },
    ],
  };
}

function assetFromSymbol(symbol: SymbolCatalogRecord, prefix = 'symbol') {
  return {
    assetId: prefix === 'symbol' ? symbol.id : symbol.id.replace(/^symbol:/, `${prefix}:`),
    revision: 'catalog',
    fingerprint: symbol.sourceHash,
    validationManifestId: `manifest:${symbol.id}`,
  };
}

function findSymbol(
  symbols: SymbolCatalogRecord[],
  queries: string[],
): SymbolCatalogRecord | undefined {
  const normalizedQueries = queries.map((query) => query.toLowerCase());
  return (
    symbols.find((symbol) =>
      normalizedQueries.some(
        (query) =>
          symbol.id.toLowerCase() === query ||
          symbol.libraryId.toLowerCase() === query ||
          symbol.name.toLowerCase() === query ||
          (symbol.aliases ?? []).some((alias) => alias.toLowerCase() === query),
      ),
    ) ??
    symbols.find((symbol) =>
      normalizedQueries.some(
        (query) =>
          symbol.id.toLowerCase().includes(query) ||
          symbol.libraryId.toLowerCase().includes(query) ||
          symbol.name.toLowerCase().includes(query) ||
          (symbol.aliases ?? []).some((alias) => alias.toLowerCase().includes(query)),
      ),
    )
  );
}

function requireSymbol(
  symbols: SymbolCatalogRecord[],
  queries: string[],
  purpose: string,
): SymbolCatalogRecord {
  const symbol = findSymbol(symbols, queries);
  if (!symbol)
    throw new PcbError(
      'ENGINEERING_VALIDATION_FAILED',
      `Buck regulator pattern requires an ingested ${purpose} symbol.`,
      `Run pcb kb ingest-symbols with a ${purpose} symbol library before drafting the pattern.`,
    );
  return symbol;
}

function resolveSingleSymbol(
  symbols: SymbolCatalogRecord[],
  query: string,
  purpose: string,
): SymbolCatalogRecord {
  const normalized = query.toLowerCase();
  const matches = symbols.filter(
    (symbol) =>
      symbol.id.toLowerCase() === normalized ||
      symbol.libraryId.toLowerCase() === normalized ||
      symbol.name.toLowerCase() === normalized ||
      (symbol.aliases ?? []).some((alias) => alias.toLowerCase() === normalized),
  );
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1)
    throw new PcbError(
      'ENGINEERING_VALIDATION_FAILED',
      `Ambiguous ${purpose} ${query}; matched ${matches.map(({ libraryId }) => libraryId).join(', ')}.`,
      'Use an exact catalog symbol ID or KiCad library ID.',
    );
  throw new PcbError(
    'ENGINEERING_VALIDATION_FAILED',
    `Unknown ${purpose} ${query}.`,
    'Ingest the regulator symbol and component intelligence before drafting the pattern.',
  );
}

function pinByRole(symbol: SymbolCatalogRecord, role: string) {
  return symbol.pins.find(
    (pin) =>
      pin.role === role ||
      pin.name.toLowerCase() === role ||
      (pin.aliases ?? []).some((alias) => alias.toLowerCase() === role),
  );
}

function componentFromSymbol(
  id: string,
  reference: string,
  value: string,
  symbol: SymbolCatalogRecord,
  pins: NonNullable<SchematicIntent['components'][number]['pins']>,
  fields: Record<string, string> = {},
): SchematicIntent['components'][number] {
  return {
    id,
    reference,
    value,
    sheetId: 'sheet:root',
    symbol: assetFromSymbol(symbol),
    footprint: assetFromSymbol(symbol, 'footprint'),
    fields: { KiCadSymbol: symbol.libraryId, ...fields },
    pins,
    requirementIds: [],
    evidenceIds: symbol.sourceIds ?? [],
    rationale: `Generated ${reference} from governed component knowledge.`,
  };
}

function twoPinComponent(
  id: string,
  reference: string,
  value: string,
  symbol: SymbolCatalogRecord,
  firstNetId: string,
  secondNetId: string,
): SchematicIntent['components'][number] {
  return componentFromSymbol(id, reference, value, symbol, [
    {
      number: '1',
      name: '1',
      electricalType: 'passive',
      requiredNetId: firstNetId,
      noConnect: false,
    },
    {
      number: '2',
      name: '2',
      electricalType: 'passive',
      requiredNetId: secondNetId,
      noConnect: false,
    },
  ]);
}

function pinBinding(
  pin: SymbolCatalogRecord['pins'][number],
  requiredNetId: string,
): SchematicIntent['components'][number]['pins'][number] {
  return {
    number: pin.number,
    name: pin.name,
    role: pin.role,
    electricalType: pin.electricalType,
    requiredNetId,
    noConnect: false,
  };
}

function net(
  id: string,
  name: string,
  domain: SchematicIntent['nets'][number]['domain'],
  evidenceIds: string[],
): SchematicIntent['nets'][number] {
  return { id, name, domain, required: true, requirementIds: [], evidenceIds };
}

function connection(
  id: string,
  netId: string,
  endpoints: ReadonlyArray<readonly [string, string]>,
): SchematicIntent['connections'][number] {
  return {
    id,
    netId,
    endpoints: endpoints.map(([componentId, pinNumber]) => ({ componentId, pinNumber })),
    requirementIds: [],
    evidenceIds: [],
  };
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9._:-]+/g, '-')
    .replace(/^-|-$/g, '');
}
