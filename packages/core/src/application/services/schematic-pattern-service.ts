import {
  schematicPatternDraftResultSchema,
  type SchematicIntent,
  type SchematicPatternDraftResult,
  type SchematicPatternSummary,
  type SymbolCatalogRecord,
} from '@pcb/contracts';
import type { SchematicKnowledgeStorePort } from '../ports/schematic-knowledge-store-port.js';
import { PcbError } from '../../domain/errors.js';
import { SchematicResolverService } from './schematic-resolver-service.js';
import { validateSchematicIntent } from './schematic-intent-service.js';

export type DraftPatternInput = {
  pattern: string;
  target: string;
  rail?: string;
  value?: string;
};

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
    if (input.pattern !== 'pull-up')
      throw new PcbError(
        'INVALID_REQUEST',
        `Pattern ${input.pattern} does not support drafting yet.`,
        'Use pull-up for the first supported draft flow.',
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
}

function pullupIntent(
  input: Required<DraftPatternInput>,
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
  return symbols.find((symbol) =>
    queries.some(
      (query) =>
        symbol.id.toLowerCase().includes(query.toLowerCase()) ||
        symbol.libraryId.toLowerCase().includes(query.toLowerCase()) ||
        symbol.name.toLowerCase().includes(query.toLowerCase()) ||
        symbol.aliases.some((alias) => alias.toLowerCase().includes(query.toLowerCase())),
    ),
  );
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9._:-]+/g, '-')
    .replace(/^-|-$/g, '');
}
