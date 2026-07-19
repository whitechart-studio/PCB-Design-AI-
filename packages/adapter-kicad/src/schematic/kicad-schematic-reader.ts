import { createHash } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { schematicReadModelSchema, type SchematicReadModel } from '@pcb/contracts';
import { PcbError, type AssetReaderPort, type SchematicReaderPort } from '@pcb/core';

type Atom = { value: string; line: number };
type Expression = Atom | { items: Expression[]; line: number };

export class KicadSchematicReader implements SchematicReaderPort {
  public constructor(private readonly assets: AssetReaderPort) {}

  public async read(path: string): Promise<SchematicReadModel> {
    return this.readTree(path, new Set<string>());
  }

  private async readTree(path: string, ancestors: Set<string>): Promise<SchematicReadModel> {
    if (ancestors.has(path)) {
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        `Cyclic hierarchical sheet reference detected at ${path}.`,
      );
    }
    const nextAncestors = new Set(ancestors).add(path);
    const root = await this.readSingle(path);
    const childModels: Array<{ declarationId: string; model: SchematicReadModel }> = [];
    for (const sheet of root.sheets.slice(1)) {
      const childPath = join(dirname(path), sheet.file);
      if (!(await this.assets.exists(childPath))) {
        root.diagnostics.push({
          code: 'SCH_SHEET_MISSING',
          severity: 'error',
          message: `Sheet ${sheet.name} references missing file ${childPath}.`,
        });
        continue;
      }
      childModels.push({
        declarationId: sheet.id,
        model: await this.readTree(childPath, nextAncestors),
      });
    }
    if (childModels.length === 0) return root;
    const sourceHash = `sha256:${createHash('sha256')
      .update([root.sourceHash, ...childModels.map(({ model }) => model.sourceHash)].join('\n'))
      .digest('hex')}`;
    return schematicReadModelSchema.parse({
      ...root,
      sourceHash,
      sheets: [
        ...root.sheets,
        ...childModels.flatMap(({ declarationId, model }) => {
          const childRootId = model.sheets[0]?.id;
          return model.sheets.slice(1).map((sheet) => ({
            ...sheet,
            ...(sheet.parentId === childRootId ? { parentId: declarationId } : {}),
          }));
        }),
      ],
      symbols: [...root.symbols, ...childModels.flatMap(({ model }) => model.symbols)],
      wires: [...root.wires, ...childModels.flatMap(({ model }) => model.wires)],
      labels: [...root.labels, ...childModels.flatMap(({ model }) => model.labels)],
      junctions: [...root.junctions, ...childModels.flatMap(({ model }) => model.junctions)],
      diagnostics: [...root.diagnostics, ...childModels.flatMap(({ model }) => model.diagnostics)],
    });
  }

  private async readSingle(path: string): Promise<SchematicReadModel> {
    const content = await this.assets.readText(path);
    let root: Expression;
    try {
      root = parse(content);
    } catch (error) {
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        `Malformed KiCad schematic ${path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (atom(first(root)) !== 'kicad_sch') {
      throw new PcbError('ENGINEERING_VALIDATION_FAILED', `${path} is not a KiCad schematic.`);
    }
    const version = atom(child(root, 'version')?.items[1]) ?? 'unknown';
    const rootUuid = atom(child(root, 'uuid')?.items[1]) ?? stableId(path, 'root');
    const source = (uuid: string) => ({ path, uuid });
    const diagnostics: SchematicReadModel['diagnostics'] = [];
    for (const tag of ['bus', 'bus_entry', 'image', 'text_box', 'rule_area']) {
      const count = children(root, tag).length;
      if (count > 0)
        diagnostics.push({
          code: 'SCH_UNSUPPORTED_CONSTRUCT',
          severity: 'warning',
          message: `${count} ${tag} construct(s) are preserved in the source but not normalized.`,
        });
    }
    const libraryPins = new Map<string, Map<string, LibraryPin>>();
    const libraryRoot = child(root, 'lib_symbols');
    for (const librarySymbol of libraryRoot ? children(libraryRoot, 'symbol') : []) {
      const libraryId = atom(librarySymbol.items[1]);
      if (!libraryId) continue;
      const pins = new Map<string, LibraryPin>();
      for (const pin of descendants(librarySymbol, 'pin')) {
        const number = atom(child(pin, 'number')?.items[1]);
        const relative = coordinates(child(pin, 'at'));
        if (!number || !relative || pins.has(number)) continue;
        pins.set(number, {
          number,
          name: atom(child(pin, 'name')?.items[1]) ?? '',
          electricalType: atom(pin.items[1]) ?? 'unspecified',
          relative,
        });
      }
      libraryPins.set(libraryId, pins);
    }

    const symbols = children(root, 'symbol').flatMap((node, index) => {
      const libraryId = atom(child(node, 'lib_id')?.items[1]);
      if (!libraryId) return [];
      const id = atom(child(node, 'uuid')?.items[1]) ?? stableId(path, `symbol:${index}`);
      const placement = coordinates(child(node, 'at')) ?? { x: 0, y: 0, angle: 0 };
      const position = { x: placement.x, y: placement.y, unit: 'mm' as const };
      const properties = new Map(
        children(node, 'property').flatMap((property) => {
          const name = atom(property.items[1]);
          const value = atom(property.items[2]);
          return name === undefined || value === undefined ? [] : [[name, value] as const];
        }),
      );
      const pins = children(node, 'pin').map((pin, pinIndex) => {
        const number = atom(pin.items[1]) ?? String(pinIndex + 1);
        const explicitPosition = point(child(pin, 'at'), false);
        const definition = libraryPins.get(libraryId)?.get(number);
        const pinPosition =
          explicitPosition ?? (definition ? transform(definition.relative, placement) : undefined);
        if (!pinPosition)
          diagnostics.push({
            code: 'SCH_PIN_POSITION_UNAVAILABLE',
            severity: 'warning',
            message: `${properties.get('Reference') ?? id} pin ${number} has no resolved position; it cannot be attached to a normalized net.`,
          });
        return {
          number,
          name: atom(child(pin, 'name')?.items[1]) ?? definition?.name ?? '',
          electricalType:
            atom(child(pin, 'type')?.items[1]) ?? definition?.electricalType ?? 'unspecified',
          ...(pinPosition ? { position: pinPosition } : {}),
        };
      });
      return [
        {
          id,
          reference: properties.get('Reference') ?? `U?${index + 1}`,
          value: properties.get('Value') ?? '',
          libraryId,
          position,
          pins,
          source: source(id),
        },
      ];
    });

    const wires = children(root, 'wire').flatMap((node, index) => {
      const id = atom(child(node, 'uuid')?.items[1]) ?? stableId(path, `wire:${index}`);
      const points =
        child(node, 'pts')
          ?.items.slice(1)
          .flatMap((item) => {
            const value = point(item, false);
            return value ? [value] : [];
          }) ?? [];
      if (points.length < 2) {
        diagnostics.push({
          code: 'SCH_WIRE_INVALID',
          severity: 'error',
          message: `Wire ${id} has fewer than two points.`,
        });
        return [];
      }
      return [{ id, points, source: source(id) }];
    });

    const labelKinds = [
      ['label', 'local'],
      ['global_label', 'global'],
      ['hierarchical_label', 'hierarchical'],
    ] as const;
    const labels = labelKinds.flatMap(([tag, kind]) =>
      children(root, tag).map((node, index) => {
        const id = atom(child(node, 'uuid')?.items[1]) ?? stableId(path, `${tag}:${index}`);
        return {
          id,
          name: atom(node.items[1]) ?? `unnamed-${index}`,
          kind,
          position: point(child(node, 'at')) ?? { x: 0, y: 0, unit: 'mm' as const },
          source: source(id),
        };
      }),
    );
    const sheetPinLabels = children(root, 'sheet').flatMap((sheetNode, sheetIndex) =>
      children(sheetNode, 'pin').map((pinNode, pinIndex) => {
        const id =
          atom(child(pinNode, 'uuid')?.items[1]) ??
          stableId(path, `sheet:${sheetIndex}:pin:${pinIndex}`);
        return {
          id,
          name: atom(pinNode.items[1]) ?? `unnamed-sheet-pin-${pinIndex}`,
          kind: 'hierarchical' as const,
          position: point(child(pinNode, 'at')) ?? { x: 0, y: 0, unit: 'mm' as const },
          source: source(id),
        };
      }),
    );
    const sheets = children(root, 'sheet').map((node, index) => {
      const id = atom(child(node, 'uuid')?.items[1]) ?? stableId(path, `sheet:${index}`);
      const properties = children(node, 'property');
      const value = (name: string) =>
        atom(properties.find((property) => atom(property.items[1]) === name)?.items[2]);
      return {
        id,
        name: value('Sheetname') ?? `Sheet ${index + 1}`,
        file: value('Sheetfile') ?? '',
        parentId: rootUuid,
        source: source(id),
      };
    });
    const junctions = children(root, 'junction').flatMap((node, index) => {
      const value = point(child(node, 'at'), false);
      const id = atom(child(node, 'uuid')?.items[1]) ?? stableId(path, `junction:${index}`);
      return value ? [{ position: value, source: source(id) }] : [];
    });
    return schematicReadModelSchema.parse({
      schemaVersion: '1.0',
      sourcePath: path,
      sourceHash: `sha256:${createHash('sha256').update(content).digest('hex')}`,
      kicadVersion: version,
      ...drawingSheet(root),
      sheets: [
        { id: rootUuid, name: basename(path), file: path, source: source(rootUuid) },
        ...sheets,
      ],
      symbols,
      wires,
      labels: [...labels, ...sheetPinLabels],
      junctions,
      diagnostics,
    });
  }
}

function drawingSheet(root: Expression): Pick<SchematicReadModel, 'drawingSheet'> {
  const titleBlock = child(root, 'title_block');
  const paper = atom(child(root, 'paper')?.items[1]);
  const title = titleBlock ? atom(child(titleBlock, 'title')?.items[1]) : undefined;
  const revision = titleBlock ? atom(child(titleBlock, 'rev')?.items[1]) : undefined;
  const date = titleBlock ? atom(child(titleBlock, 'date')?.items[1]) : undefined;
  const company = titleBlock ? atom(child(titleBlock, 'company')?.items[1]) : undefined;
  const comments = titleBlock
    ? children(titleBlock, 'comment')
        .map((item) => atom(item.items[2]))
        .filter((value): value is string => Boolean(value))
    : [];
  if (!paper && !title && !revision && !date && !company && comments.length === 0) return {};
  return {
    drawingSheet: {
      ...(paper ? { paper } : {}),
      ...(title ? { title } : {}),
      ...(revision ? { revision } : {}),
      ...(date ? { date } : {}),
      ...(company ? { company } : {}),
      comments,
    },
  };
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
    if (token.value !== '(') {
      if (token.value === ')') throw new Error(`unexpected ) at line ${token.line}`);
      return token;
    }
    const items: Expression[] = [];
    while (tokens[cursor]?.value !== ')') items.push(expression());
    if (!tokens[cursor]) throw new Error(`unclosed list at line ${token.line}`);
    cursor += 1;
    return { items, line: token.line };
  };
  const root = expression();
  if (cursor !== tokens.length)
    throw new Error(`unexpected content at line ${tokens[cursor]?.line ?? 1}`);
  return root;
}

function list(value: Expression | undefined): value is { items: Expression[]; line: number } {
  return value !== undefined && 'items' in value;
}
function atom(value: Expression | undefined): string | undefined {
  return value && !('items' in value) ? value.value : undefined;
}
function first(value: Expression): Expression | undefined {
  return list(value) ? value.items[0] : undefined;
}
function child(value: Expression, name: string) {
  return list(value)
    ? (value.items.find((item) => list(item) && atom(item.items[0]) === name) as
        { items: Expression[]; line: number } | undefined)
    : undefined;
}
function children(value: Expression, name: string) {
  return list(value)
    ? value.items.filter(
        (item): item is { items: Expression[]; line: number } =>
          list(item) && atom(item.items[0]) === name,
      )
    : [];
}
function descendants(
  value: Expression,
  name: string,
): Array<{ items: Expression[]; line: number }> {
  if (!list(value)) return [];
  return value.items.flatMap((item) => [
    ...(list(item) && atom(item.items[0]) === name ? [item] : []),
    ...descendants(item, name),
  ]);
}
function point(value: Expression | undefined, fallback = true) {
  if (!list(value)) return fallback ? { x: 0, y: 0, unit: 'mm' as const } : undefined;
  const x = Number(atom(value.items[1]));
  const y = Number(atom(value.items[2]));
  return Number.isFinite(x) && Number.isFinite(y)
    ? { x, y, unit: 'mm' as const }
    : fallback
      ? { x: 0, y: 0, unit: 'mm' as const }
      : undefined;
}
function stableId(path: string, value: string) {
  return createHash('sha256').update(`${path}:${value}`).digest('hex').slice(0, 24);
}

type Coordinates = { x: number; y: number; angle: number };
type LibraryPin = { number: string; name: string; electricalType: string; relative: Coordinates };

function coordinates(value: Expression | undefined): Coordinates | undefined {
  if (!list(value)) return undefined;
  const x = Number(atom(value.items[1]));
  const y = Number(atom(value.items[2]));
  const angle = Number(atom(value.items[3]) ?? 0);
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(angle)
    ? { x, y, angle }
    : undefined;
}

function transform(relative: Coordinates, placement: Coordinates) {
  const radians = (placement.angle * Math.PI) / 180;
  return {
    x: placement.x + relative.x * Math.cos(radians) - relative.y * Math.sin(radians),
    y: placement.y + relative.x * Math.sin(radians) + relative.y * Math.cos(radians),
    unit: 'mm' as const,
  };
}
