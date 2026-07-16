import { createHash } from 'node:crypto';
import {
  footprintCatalogRecordSchema,
  symbolCatalogRecordSchema,
  type FootprintCatalogPad,
  type FootprintCatalogRecord,
  type SymbolCatalogBounds,
  type SymbolCatalogPin,
  type SymbolCatalogPinGeometry,
  type SymbolCatalogRecord,
} from '@pcb/contracts';
import { PcbError, type AssetReaderPort, type LibraryCatalogReaderPort } from '@pcb/core';

type Atom = { value: string; line: number };
type Expression = Atom | { items: Expression[]; line: number };

export class KicadLibraryCatalogReader implements LibraryCatalogReaderPort {
  constructor(private readonly assets: AssetReaderPort) {}

  async readSymbols(path: string): Promise<SymbolCatalogRecord[]> {
    const content = await this.assets.readText(path);
    const root = parseKicad(content, path);
    if (atom(first(root)) !== 'kicad_symbol_lib')
      throw new PcbError('ENGINEERING_VALIDATION_FAILED', `${path} is not a KiCad symbol library.`);
    const sourceHash = sha256(content);
    return children(root, 'symbol')
      .map((node) => symbolRecord(path, sourceHash, node))
      .sort((left, right) => left.libraryId.localeCompare(right.libraryId));
  }

  async readFootprints(path: string): Promise<FootprintCatalogRecord[]> {
    const content = await this.assets.readText(path);
    const root = parseKicad(content, path);
    if (atom(first(root)) !== 'footprint')
      throw new PcbError('ENGINEERING_VALIDATION_FAILED', `${path} is not a KiCad footprint.`);
    return [footprintRecord(path, sha256(content), root)];
  }
}

function symbolRecord(
  path: string,
  sourceHash: string,
  node: { items: Expression[]; line: number },
) {
  const libraryId = atom(node.items[1]);
  if (!libraryId)
    throw new PcbError('ENGINEERING_VALIDATION_FAILED', `Symbol at line ${node.line} has no ID.`);
  const properties = readProperties(node);
  const pins = descendants(node, 'pin')
    .map((pin) => symbolPin(path, pin))
    .sort((left, right) => left.number.localeCompare(right.number));
  const bounds = symbolBounds(pins);
  const aliases = [
    ...new Set([
      ...splitWords(properties.get('ki_keywords')),
      ...splitWords(properties.get('Keywords')),
      ...splitWords(properties.get('Aliases')),
    ]),
  ].sort();
  return symbolCatalogRecordSchema.parse({
    schemaVersion: '1.0',
    id: stableCatalogId('symbol', libraryId),
    libraryId,
    name: libraryId.split(':').at(-1) ?? libraryId,
    sourcePath: path,
    sourceHash,
    aliases,
    properties: Object.fromEntries(
      [...properties.entries()].sort(([a], [b]) => a.localeCompare(b)),
    ),
    ...(bounds ? { bounds } : {}),
    pins,
  });
}

function symbolPin(path: string, pin: { items: Expression[]; line: number }): SymbolCatalogPin {
  const number = atom(child(pin, 'number')?.items[1]);
  if (!number)
    throw new PcbError(
      'ENGINEERING_VALIDATION_FAILED',
      `Symbol pin at ${path}:${pin.line} has no number.`,
    );
  const geometry = pinGeometry(pin);
  return {
    number,
    name: atom(child(pin, 'name')?.items[1]) ?? '',
    electricalType: atom(pin.items[1]) ?? 'unspecified',
    unit: 1,
    hidden: hasAtom(pin, 'hide'),
    ...(geometry ? { geometry } : {}),
    source: { path, line: pin.line },
  };
}

function pinGeometry(pin: { items: Expression[] }): SymbolCatalogPinGeometry | undefined {
  const at = child(pin, 'at');
  if (!at) return undefined;
  const xMm = Number(atom(at.items[1]));
  const yMm = Number(atom(at.items[2]));
  const angleDeg = Number(atom(at.items[3]) ?? 0);
  if (!Number.isFinite(xMm) || !Number.isFinite(yMm) || !Number.isFinite(angleDeg))
    return undefined;
  const parsedLength = Number(atom(child(pin, 'length')?.items[1]) ?? 0);
  const lengthMm = Number.isFinite(parsedLength) ? parsedLength : 0;
  const radians = (angleDeg * Math.PI) / 180;
  return {
    position: { xMm, yMm },
    angleDeg,
    lengthMm,
    connectionPoint: { xMm, yMm },
    graphicEnd: {
      xMm: roundMm(xMm + Math.cos(radians) * lengthMm),
      yMm: roundMm(yMm + Math.sin(radians) * lengthMm),
    },
  };
}

function symbolBounds(pins: SymbolCatalogPin[]): SymbolCatalogBounds | undefined {
  const points = pins.flatMap((pin) =>
    pin.geometry ? [pin.geometry.connectionPoint, pin.geometry.graphicEnd] : [],
  );
  if (points.length === 0) return undefined;
  const minXmm = Math.min(...points.map((point) => point.xMm));
  const minYmm = Math.min(...points.map((point) => point.yMm));
  const maxXmm = Math.max(...points.map((point) => point.xMm));
  const maxYmm = Math.max(...points.map((point) => point.yMm));
  return {
    minXmm: roundMm(minXmm),
    minYmm: roundMm(minYmm),
    maxXmm: roundMm(maxXmm),
    maxYmm: roundMm(maxYmm),
    widthMm: roundMm(maxXmm - minXmm),
    heightMm: roundMm(maxYmm - minYmm),
  };
}

function footprintRecord(
  path: string,
  sourceHash: string,
  node: { items: Expression[]; line: number },
): FootprintCatalogRecord {
  const name = atom(node.items[1]);
  if (!name)
    throw new PcbError('ENGINEERING_VALIDATION_FAILED', `Footprint at ${path}:1 has no name.`);
  const properties = readProperties(node);
  const pads = children(node, 'pad')
    .map((pad) => footprintPad(path, pad))
    .sort((left, right) => left.number.localeCompare(right.number));
  return footprintCatalogRecordSchema.parse({
    schemaVersion: '1.0',
    id: stableCatalogId('footprint', name),
    name,
    sourcePath: path,
    sourceHash,
    properties: Object.fromEntries(
      [...properties.entries()].sort(([a], [b]) => a.localeCompare(b)),
    ),
    pads,
  });
}

function footprintPad(
  path: string,
  pad: { items: Expression[]; line: number },
): FootprintCatalogPad {
  const number = atom(pad.items[1]);
  if (!number)
    throw new PcbError(
      'ENGINEERING_VALIDATION_FAILED',
      `Footprint pad at ${path}:${pad.line} has no number.`,
    );
  const size = child(pad, 'size');
  const drill = child(pad, 'drill');
  return {
    number,
    type: atom(pad.items[2]) ?? 'unknown',
    shape: atom(pad.items[3]) ?? 'unknown',
    layers:
      child(pad, 'layers')
        ?.items.slice(1)
        .flatMap((item) => atom(item) ?? []) ?? [],
    size: {
      widthMm: Number(atom(size?.items[1]) ?? 0),
      heightMm: Number(atom(size?.items[2]) ?? 0),
    },
    ...(drill ? { drillMm: Number(atom(drill.items[1]) ?? 0) } : {}),
    source: { path, line: pad.line },
  };
}

function readProperties(node: { items: Expression[] }): Map<string, string> {
  return new Map(
    children(node, 'property').flatMap((property) => {
      const name = atom(property.items[1]);
      const value = atom(property.items[2]);
      return name === undefined || value === undefined ? [] : [[name, value] as const];
    }),
  );
}

function roundMm(value: number): number {
  const rounded = Math.round(value * 1_000_000) / 1_000_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function parseKicad(content: string, path: string): { items: Expression[]; line: number } {
  let root: Expression;
  try {
    root = parse(content);
  } catch (error) {
    throw new PcbError(
      'ENGINEERING_VALIDATION_FAILED',
      `Malformed KiCad library ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if ('value' in root) throw new PcbError('ENGINEERING_VALIDATION_FAILED', `${path} is empty.`);
  return root;
}

function tokenize(input: string): Atom[] {
  const tokens: Atom[] = [];
  let index = 0;
  let line = 1;
  while (index < input.length) {
    const character = input[index]!;
    if (character === '\n') {
      line += 1;
      index += 1;
      continue;
    }
    if (/\s/.test(character)) {
      index += 1;
      continue;
    }
    if (character === '(' || character === ')') {
      tokens.push({ value: character, line });
      index += 1;
      continue;
    }
    if (character === '"') {
      const start = line;
      let value = '';
      index += 1;
      let closed = false;
      while (index < input.length) {
        const current = input[index++]!;
        if (current === '"') {
          closed = true;
          break;
        }
        if (current === '\\') {
          const escaped = input[index++];
          if (escaped === undefined) break;
          value += escaped === 'n' ? '\n' : escaped;
        } else {
          if (current === '\n') line += 1;
          value += current;
        }
      }
      if (!closed) throw new Error(`unterminated string at line ${start}`);
      tokens.push({ value, line: start });
      continue;
    }
    const start = index;
    while (index < input.length && !/[\s()]/.test(input[index]!)) index += 1;
    tokens.push({ value: input.slice(start, index), line });
  }
  return tokens;
}

function parse(input: string): Expression {
  const tokens = tokenize(input);
  let cursor = 0;
  const expression = (): Expression => {
    const token = tokens[cursor++];
    if (!token) throw new Error('unexpected end of file');
    if (token.value !== '(') return token;
    const items: Expression[] = [];
    const line = token.line;
    while (tokens[cursor]?.value !== ')') items.push(expression());
    if (!tokens[cursor]) throw new Error(`unclosed list starting at line ${line}`);
    cursor += 1;
    return { items, line };
  };
  const root = expression();
  if (cursor !== tokens.length) throw new Error(`unexpected token at line ${tokens[cursor]!.line}`);
  return root;
}

function first(expression: Expression): Expression | undefined {
  return 'items' in expression ? expression.items[0] : undefined;
}
function atom(expression: Expression | undefined): string | undefined {
  return expression && 'value' in expression ? expression.value : undefined;
}
function child(
  expression: { items: Expression[] },
  name: string,
): { items: Expression[]; line: number } | undefined {
  return expression.items.find(
    (item): item is { items: Expression[]; line: number } =>
      'items' in item && atom(item.items[0]) === name,
  );
}
function children(
  expression: { items: Expression[] },
  name: string,
): Array<{ items: Expression[]; line: number }> {
  return expression.items.filter(
    (item): item is { items: Expression[]; line: number } =>
      'items' in item && atom(item.items[0]) === name,
  );
}
function descendants(
  expression: { items: Expression[] },
  name: string,
): Array<{ items: Expression[]; line: number }> {
  return expression.items.flatMap((item) => {
    if (!('items' in item)) return [];
    return [...(atom(item.items[0]) === name ? [item] : []), ...descendants(item, name)];
  });
}
function hasAtom(expression: { items: Expression[] }, value: string): boolean {
  return expression.items.some((item) => atom(item) === value);
}
function splitWords(value: string | undefined): string[] {
  return value?.split(/[\s,]+/).filter(Boolean) ?? [];
}
function sha256(value: string): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(value).digest('hex')}`;
}
function stableCatalogId(kind: string, value: string): string {
  const slug = value.replace(/[^a-zA-Z0-9._:/-]+/g, '-');
  return `${kind}:${slug}`;
}
