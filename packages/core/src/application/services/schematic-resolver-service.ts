import {
  schematicResolverResultSchema,
  type SchematicResolvedEndpointCandidate,
  type SchematicResolvedReference,
  type SchematicResolverFinding,
  type SchematicResolverResult,
  type SymbolCatalogRecord,
} from '@pcb/contracts';
import type { SchematicKnowledgeStorePort } from '../ports/schematic-knowledge-store-port.js';
import { PcbError } from '../../domain/errors.js';

const rails = new Map<string, { role: 'power' | 'ground'; aliases: string[] }>([
  ['gnd', { role: 'ground', aliases: ['ground', '0v', 'vss'] }],
  ['ground', { role: 'ground', aliases: ['gnd', '0v', 'vss'] }],
  ['vss', { role: 'ground', aliases: ['gnd', 'ground', '0v'] }],
  ['3v3', { role: 'power', aliases: ['3.3v', '+3v3', 'vdd', 'vcc'] }],
  ['3.3v', { role: 'power', aliases: ['3v3', '+3v3', 'vdd', 'vcc'] }],
  ['5v', { role: 'power', aliases: ['+5v', 'vcc', 'vbus'] }],
  ['vbus', { role: 'power', aliases: ['5v', '+5v'] }],
  ['vcc', { role: 'power', aliases: ['vdd', '3v3', '5v'] }],
  ['vdd', { role: 'power', aliases: ['vcc', '3v3'] }],
]);

export class SchematicResolverService {
  constructor(private readonly store: SchematicKnowledgeStorePort) {}

  async resolve(expression: string): Promise<SchematicResolverResult> {
    const normalized = expression.trim();
    if (!normalized) throw new PcbError('INVALID_REQUEST', 'Resolve expression cannot be empty.');
    const parts = splitExpression(normalized);
    if (parts.length < 1)
      throw new PcbError(
        'INVALID_REQUEST',
        'Resolve expression must contain at least one reference.',
        'Use forms like ESP32.EN or ESP32.EN -> 3V3.',
      );
    const catalog = await this.store.catalog();
    const references = parts.map((part) => resolveReference(part, catalog.symbols));
    const findings = findingsFor(references);
    const status = resultStatus(references, findings);
    return schematicResolverResultSchema.parse({
      schemaVersion: '1.0',
      expression,
      status,
      references,
      findings,
    });
  }
}

function splitExpression(expression: string): string[] {
  return expression
    .split(/\s*(?:->|=>|-->|to|connects? to)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function resolveReference(raw: string, symbols: SymbolCatalogRecord[]): SchematicResolvedReference {
  const endpoint = parseEndpoint(raw);
  if (!endpoint) return resolveNet(raw);
  const candidates = symbols
    .flatMap((symbol) => endpointCandidates(symbol, endpoint.symbol, endpoint.pin))
    .sort(
      (left, right) =>
        right.confidence - left.confidence ||
        left.libraryId.localeCompare(right.libraryId) ||
        left.pinNumber.localeCompare(right.pinNumber),
    );
  const bestConfidence = candidates[0]?.confidence ?? 0;
  const best = candidates.filter((candidate) => candidate.confidence === bestConfidence);
  return {
    raw,
    kind: 'endpoint',
    status: best.length === 0 ? 'unresolved' : best.length === 1 ? 'resolved' : 'ambiguous',
    candidates: best.length > 1 ? best : candidates.slice(0, 5),
  };
}

function parseEndpoint(raw: string): { symbol: string; pin: string } | undefined {
  const match = /^\s*([a-zA-Z0-9._:/-]+)\.([a-zA-Z0-9._:/-]+)\s*$/.exec(raw);
  return match ? { symbol: match[1]!, pin: match[2]! } : undefined;
}

function endpointCandidates(
  symbol: SymbolCatalogRecord,
  symbolQuery: string,
  pinQuery: string,
): SchematicResolvedEndpointCandidate[] {
  const symbolScore = scoreSymbol(symbol, symbolQuery);
  if (symbolScore.score === 0) return [];
  return symbol.pins.flatMap((pin) => {
    const pinScore = scorePin(pin, pinQuery);
    if (pinScore.score === 0) return [];
    return [
      {
        symbolId: symbol.id,
        libraryId: symbol.libraryId,
        symbolName: symbol.name,
        pinNumber: pin.number,
        pinName: pin.name,
        electricalType: pin.electricalType,
        confidence: Math.min(
          1,
          Number((symbolScore.score * 0.55 + pinScore.score * 0.45).toFixed(3)),
        ),
        matchedFields: [...symbolScore.fields, ...pinScore.fields].sort(),
      },
    ];
  });
}

function scoreSymbol(
  symbol: SymbolCatalogRecord,
  query: string,
): { score: number; fields: string[] } {
  const normalized = normalize(query);
  const fields: string[] = [];
  let score = 0;
  for (const [field, value] of [
    ['symbol.id', symbol.id],
    ['symbol.libraryId', symbol.libraryId],
    ['symbol.name', symbol.name],
    ...symbol.aliases.map((alias) => ['symbol.alias', alias] as const),
  ] as const) {
    const fieldScore = scoreText(value, normalized);
    if (fieldScore > 0) {
      fields.push(field);
      score = Math.max(score, fieldScore);
    }
  }
  return { score, fields };
}

function scorePin(
  pin: SymbolCatalogRecord['pins'][number],
  query: string,
): { score: number; fields: string[] } {
  const normalized = normalize(query);
  const fields: string[] = [];
  let score = 0;
  for (const [field, value] of [
    ['pin.number', pin.number],
    ['pin.name', pin.name],
    ['pin.electricalType', pin.electricalType],
  ] as const) {
    const fieldScore = scoreText(value, normalized);
    if (fieldScore > 0) {
      fields.push(field);
      score = Math.max(score, fieldScore);
    }
  }
  return { score, fields };
}

function scoreText(value: string, normalizedQuery: string): number {
  const normalizedValue = normalize(value);
  if (normalizedValue === normalizedQuery) return 1;
  if (normalizedValue.includes(normalizedQuery)) return 0.72;
  return 0;
}

function resolveNet(raw: string): SchematicResolvedReference {
  const normalized = normalize(raw);
  const rail = rails.get(normalized);
  if (rail)
    return {
      raw,
      kind: 'net',
      status: 'resolved',
      candidates: [],
      net: { name: raw, role: rail.role, aliases: rail.aliases },
    };
  return {
    raw,
    kind: 'net',
    status: 'resolved',
    candidates: [],
    net: { name: raw, role: inferNetRole(normalized), aliases: [] },
  };
}

function inferNetRole(normalized: string): 'signal' | 'interface' | 'clock' | 'reset' | 'analog' {
  if (/^(rst|reset|en|enable|chip_pu|chip-pu)/.test(normalized)) return 'reset';
  if (/^(clk|clock|xtal)/.test(normalized)) return 'clock';
  if (/^(usb|i2c|spi|uart|can|eth|jtag)/.test(normalized)) return 'interface';
  if (/^(ain|adc|dac|vref)/.test(normalized)) return 'analog';
  return 'signal';
}

function findingsFor(references: SchematicResolvedReference[]): SchematicResolverFinding[] {
  const findings: SchematicResolverFinding[] = [];
  for (const reference of references) {
    if (reference.status === 'unresolved')
      findings.push({
        code: 'SCH_RESOLVE_REFERENCE_UNRESOLVED',
        severity: 'error',
        message: `Could not resolve ${reference.raw}.`,
        remediation: 'Ingest the relevant symbol library or use an exact symbol.pin reference.',
      });
    if (reference.status === 'ambiguous')
      findings.push({
        code: 'SCH_RESOLVE_REFERENCE_AMBIGUOUS',
        severity: 'error',
        message: `${reference.raw} matches multiple endpoint candidates.`,
        remediation: 'Use an exact catalog symbol ID, KiCad library ID, or pin number.',
      });
    for (const candidate of reference.candidates)
      if (normalize(candidate.electricalType) === 'noconnect')
        findings.push({
          code: 'SCH_RESOLVE_NO_CONNECT_PIN',
          severity: 'error',
          message: `${reference.raw} resolves to no-connect pin ${candidate.symbolId}.${candidate.pinNumber}.`,
          remediation: 'Choose a connectable pin or mark the pin explicitly no-connect in intent.',
        });
  }
  const endpointReferences = references.filter((reference) => reference.kind === 'endpoint');
  if (
    endpointReferences.length >= 2 &&
    endpointReferences
      .flatMap((reference) => reference.candidates.slice(0, 1))
      .filter((candidate) => normalize(candidate.electricalType) === 'powerout').length > 1
  )
    findings.push({
      code: 'SCH_RESOLVE_POWER_OUTPUT_CONFLICT',
      severity: 'error',
      message: 'Expression connects multiple power output pins.',
      remediation: 'Connect only one regulator/source output to a rail unless explicitly reviewed.',
    });
  return findings.sort((left, right) => left.code.localeCompare(right.code));
}

function resultStatus(
  references: SchematicResolvedReference[],
  findings: SchematicResolverFinding[],
): SchematicResolverResult['status'] {
  if (findings.some((finding) => finding.code === 'SCH_RESOLVE_REFERENCE_AMBIGUOUS'))
    return 'ambiguous';
  if (references.some((reference) => reference.status === 'unresolved')) return 'unresolved';
  if (findings.some((finding) => finding.severity === 'error')) return 'invalid';
  return 'resolved';
}

function normalize(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_+.-]+/g, '');
}
