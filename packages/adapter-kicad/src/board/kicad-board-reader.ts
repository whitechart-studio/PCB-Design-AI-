import { createHash } from 'node:crypto';
import { boardReadModelSchema, type BoardReadModel } from '@pcb/contracts';
import { PcbError, type AssetReaderPort, type BoardReaderPort } from '@pcb/core';

type Atom = { value: string; line: number };
type List = { items: Expr[]; line: number };
type Expr = Atom | List;
const mm = (x: number, y: number) => ({ x, y, unit: 'mm' as const });

export class KicadBoardReader implements BoardReaderPort {
  public constructor(private readonly assets: AssetReaderPort) {}
  public async read(path: string): Promise<BoardReadModel> {
    const content = await this.assets.readText(path);
    let root: Expr;
    try {
      root = parse(content);
    } catch (error) {
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        `Malformed KiCad board ${path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (atom(list(root)?.items[0]) !== 'kicad_pcb')
      throw new PcbError('ENGINEERING_VALIDATION_FAILED', `${path} is not a KiCad board.`);
    const source = (uuid: string) => ({ path, uuid });
    const id = (node: Expr, fallback: string) =>
      atom(child(node, 'uuid')?.items[1]) ?? stable(path, fallback);
    const version = atom(child(root, 'version')?.items[1]) ?? 'unknown';
    const thicknessMm = number(child(child(root, 'general'), 'thickness')?.items[1]) ?? 1.6;
    const layers = (child(root, 'layers')?.items.slice(1) ?? []).flatMap((entry) => {
      const value = list(entry);
      if (!value) return [];
      const layerId = number(value.items[0]);
      const name = atom(value.items[1]);
      const type = atom(value.items[2]);
      return layerId === undefined || !name || !type
        ? []
        : [{ id: layerId, name, type, copper: name.endsWith('.Cu') }];
    });
    const nets = children(root, 'net').flatMap((node) => {
      const netId = number(node.items[1]);
      const name = atom(node.items[2]);
      return netId === undefined || name === undefined ? [] : [{ id: netId, name }];
    });
    const footprints = children(root, 'footprint').map((node, index) => {
      const footprintId = id(node, `footprint:${index}`);
      const placement = coordinates(child(node, 'at')) ?? { x: 0, y: 0, angle: 0 };
      const properties = new Map(
        children(node, 'property').flatMap((property) => {
          const key = atom(property.items[1]);
          const value = atom(property.items[2]);
          return key && value !== undefined ? [[key, value] as const] : [];
        }),
      );
      const pads = children(node, 'pad').map((pad, padIndex) => {
        const padId = id(pad, `${footprintId}:pad:${atom(pad.items[1]) || padIndex}`);
        const relative = coordinates(child(pad, 'at')) ?? { x: 0, y: 0, angle: 0 };
        const position = transform(relative, placement);
        const size = child(pad, 'size');
        const drill = child(pad, 'drill');
        const net = child(pad, 'net');
        const sx = number(size?.items[1]);
        const sy = number(size?.items[2]);
        return {
          id: padId,
          number: atom(pad.items[1]) ?? String(padIndex + 1),
          type: atom(pad.items[2]) ?? 'unknown',
          shape: atom(pad.items[3]) ?? 'unknown',
          position,
          ...(sx !== undefined && sy !== undefined ? { size: mm(sx, sy) } : {}),
          ...(number(drill?.items[1]) ? { drillMm: number(drill?.items[1])! } : {}),
          ...(number(net?.items[1]) !== undefined ? { netId: number(net?.items[1])! } : {}),
          source: source(padId),
        };
      });
      const models = children(node, 'model').map((model) => ({
        path: atom(model.items[1]) ?? '',
        offsetMm: vector3(child(child(model, 'offset'), 'xyz'), { x: 0, y: 0, z: 0 }),
        scale: vector3(child(child(model, 'scale'), 'xyz'), { x: 1, y: 1, z: 1 }),
        rotationDeg: vector3(child(child(model, 'rotate'), 'xyz'), { x: 0, y: 0, z: 0 }),
      }));
      return {
        id: footprintId,
        libraryId: atom(node.items[1]) ?? '',
        reference: properties.get('Reference') ?? '',
        value: properties.get('Value') ?? '',
        layer: atom(child(node, 'layer')?.items[1]) ?? '',
        position: mm(placement.x, placement.y),
        rotationDeg: placement.angle,
        models,
        source: source(footprintId),
        pads,
      };
    });
    const tracks = children(root, 'segment').map((node, index) => {
      const trackId = id(node, `segment:${index}`);
      return {
        id: trackId,
        start: point(child(node, 'start')),
        end: point(child(node, 'end')),
        widthMm: number(child(node, 'width')?.items[1]) ?? 0.001,
        layer: atom(child(node, 'layer')?.items[1]) ?? '',
        netId: number(child(node, 'net')?.items[1]) ?? 0,
        source: source(trackId),
      };
    });
    const vias = children(root, 'via').map((node, index) => {
      const viaId = id(node, `via:${index}`);
      return {
        id: viaId,
        position: point(child(node, 'at')),
        sizeMm: number(child(node, 'size')?.items[1]) ?? 0.001,
        drillMm: number(child(node, 'drill')?.items[1]) ?? 0.001,
        layers:
          child(node, 'layers')
            ?.items.slice(1)
            .flatMap((item) => atom(item) ?? []) ?? [],
        netId: number(child(node, 'net')?.items[1]) ?? 0,
        source: source(viaId),
      };
    });
    const zones = children(root, 'zone').map((node, index) => {
      const zoneId = id(node, `zone:${index}`);
      const polygon = child(node, 'polygon');
      return {
        id: zoneId,
        netId: number(child(node, 'net')?.items[1]) ?? 0,
        netName: atom(child(node, 'net_name')?.items[1]) ?? '',
        layers:
          child(node, 'layers')
            ?.items.slice(1)
            .flatMap((item) => atom(item) ?? []) ??
          (atom(child(node, 'layer')?.items[1]) ? [atom(child(node, 'layer')?.items[1])!] : []),
        keepout: Boolean(child(node, 'keepout')),
        polygon: points(child(polygon ?? node, 'pts')),
        source: source(zoneId),
      };
    });
    const graphics = [
      ['gr_line', 'line'],
      ['gr_rect', 'rect'],
      ['gr_circle', 'circle'],
      ['gr_arc', 'arc'],
      ['gr_poly', 'polygon'],
    ] as const;
    const parsedGraphics = graphics.flatMap(([tag, kind]) =>
      children(root, tag).map((node, index) => {
        const graphicId = id(node, `${tag}:${index}`);
        const values =
          kind === 'line' || kind === 'rect'
            ? [point(child(node, 'start')), point(child(node, 'end'))]
            : kind === 'circle'
              ? [point(child(node, 'center')), point(child(node, 'end'))]
              : kind === 'arc'
                ? [
                    point(child(node, 'start')),
                    point(child(node, 'mid')),
                    point(child(node, 'end')),
                  ]
                : points(child(node, 'pts'));
        return {
          id: graphicId,
          kind,
          layer: atom(child(node, 'layer')?.items[1]) ?? '',
          points: values,
          source: source(graphicId),
        };
      }),
    );
    const groups = children(root, 'group').map((node, index) => {
      const groupId = id(node, `group:${index}`);
      return {
        id: groupId,
        name: atom(node.items[1]) ?? '',
        members:
          child(node, 'members')
            ?.items.slice(1)
            .flatMap((item) => atom(item) ?? []) ?? [],
        source: source(groupId),
      };
    });
    const dimensions = children(root, 'dimension').map((node, index) => {
      const dimensionId = id(node, `dimension:${index}`);
      return {
        id: dimensionId,
        type: atom(child(node, 'type')?.items[1]) ?? 'unknown',
        layer: atom(child(node, 'layer')?.items[1]) ?? '',
        points: descendants(node, 'pts').flatMap((ptsNode) => points(ptsNode)),
        source: source(dimensionId),
      };
    });
    const parsedNetClasses = descendants(root, 'net_class').map((node) => ({
      name: atom(node.items[1]) ?? 'Default',
      ...(number(child(node, 'clearance')?.items[1]) !== undefined
        ? { clearanceMm: number(child(node, 'clearance')?.items[1])! }
        : {}),
      ...(number(child(node, 'trace_width')?.items[1]) !== undefined
        ? { trackWidthMm: number(child(node, 'trace_width')?.items[1])! }
        : {}),
      ...(number(child(node, 'via_dia')?.items[1]) !== undefined
        ? { viaSizeMm: number(child(node, 'via_dia')?.items[1])! }
        : {}),
      ...(number(child(node, 'via_drill')?.items[1]) !== undefined
        ? { viaDrillMm: number(child(node, 'via_drill')?.items[1])! }
        : {}),
      nets: children(node, 'add_net').flatMap((item) => atom(item.items[1]) ?? []),
    }));
    const netClasses = parsedNetClasses.length
      ? parsedNetClasses
      : [{ name: 'Default', nets: nets.filter((net) => net.id !== 0).map((net) => net.name) }];
    const stackup = child(child(root, 'setup') ?? root, 'stackup');
    const stackLayers = children(stackup ?? root, 'layer').map((node) => {
      const thickness = number(child(node, 'thickness')?.items[1]);
      const copperWeightOz =
        atom(node.items[1])?.endsWith('.Cu') && thickness ? thickness / 0.03479 : undefined;
      return {
        name: atom(node.items[1]) ?? '',
        type: atom(child(node, 'type')?.items[1]) ?? '',
        thicknessMm: thickness ?? null,
        material: atom(child(node, 'material')?.items[1]) ?? null,
        epsilonR: number(child(node, 'epsilon_r')?.items[1]) ?? null,
        lossTangent: number(child(node, 'loss_tangent')?.items[1]) ?? null,
        copperWeightOz: copperWeightOz ?? null,
      };
    });
    const known = new Set([
      'version',
      'generator',
      'generator_version',
      'general',
      'paper',
      'layers',
      'setup',
      'net',
      'footprint',
      'segment',
      'arc',
      'via',
      'zone',
      'gr_line',
      'gr_rect',
      'gr_circle',
      'gr_arc',
      'gr_poly',
      'group',
      'dimension',
      'embedded_fonts',
    ]);
    const unsupported = list(root)!
      .items.slice(1)
      .flatMap((item) => {
        const tag = atom(list(item)?.items[0]);
        return tag && !known.has(tag) ? [tag] : [];
      });
    return boardReadModelSchema.parse({
      schemaVersion: '1.0',
      sourcePath: path,
      sourceHash: `sha256:${createHash('sha256').update(content).digest('hex')}`,
      kicadVersion: version,
      thicknessMm,
      layers,
      nets,
      footprints,
      tracks,
      vias,
      zones,
      graphics: parsedGraphics,
      groups,
      dimensions,
      rules: { netClasses },
      stackup: {
        finish: atom(child(stackup ?? root, 'copper_finish')?.items[1]) ?? null,
        layers: stackLayers,
      },
      diagnostics: [...new Set(unsupported)].map((tag) => ({
        code: 'PCB_UNSUPPORTED_SYNTAX',
        severity: 'warning',
        message: `Unsupported top-level board construct ${tag} was not normalized.`,
      })),
    });
  }
}

function tokenize(input: string): Atom[] {
  const out: Atom[] = [];
  let i = 0;
  let line = 1;
  while (i < input.length) {
    const c = input[i]!;
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '(' || c === ')') {
      out.push({ value: c, line });
      i++;
      continue;
    }
    if (c === '"') {
      const start = line;
      let value = '';
      let closed = false;
      i++;
      while (i < input.length) {
        const current = input[i++]!;
        if (current === '"') {
          closed = true;
          break;
        }
        if (current === '\\') value += input[i++] ?? '';
        else {
          value += current;
          if (current === '\n') line++;
        }
      }
      if (!closed) throw new Error(`unterminated string at line ${start}`);
      out.push({ value, line: start });
      continue;
    }
    const start = i;
    while (i < input.length && !/[\s()]/.test(input[i]!)) i++;
    out.push({ value: input.slice(start, i), line });
  }
  return out;
}
function parse(input: string): Expr {
  const tokens = tokenize(input);
  let cursor = 0;
  const read = (): Expr => {
    const token = tokens[cursor++];
    if (!token) throw new Error('unexpected end of file');
    if (token.value !== '(') {
      if (token.value === ')') throw new Error(`unexpected ) at line ${token.line}`);
      return token;
    }
    const items: Expr[] = [];
    while (tokens[cursor]?.value !== ')') items.push(read());
    if (!tokens[cursor]) throw new Error(`unclosed list at line ${token.line}`);
    cursor++;
    return { items, line: token.line };
  };
  const root = read();
  if (cursor !== tokens.length)
    throw new Error(`unexpected content at line ${tokens[cursor]?.line ?? 1}`);
  return root;
}
function list(value: Expr | undefined): List | undefined {
  return value && 'items' in value ? value : undefined;
}
function atom(value: Expr | undefined): string | undefined {
  return value && !('items' in value) ? value.value : undefined;
}
function number(value: Expr | undefined): number | undefined {
  const valueNumber = Number(atom(value));
  return Number.isFinite(valueNumber) ? valueNumber : undefined;
}
function child(value: Expr | undefined, name: string): List | undefined {
  return list(value)?.items.find((item) => atom(list(item)?.items[0]) === name) as List | undefined;
}
function children(value: Expr | undefined, name: string): List[] {
  return (
    list(value)?.items.filter(
      (item): item is List => Boolean(list(item)) && atom(list(item)?.items[0]) === name,
    ) ?? []
  );
}
function descendants(value: Expr | undefined, name: string): List[] {
  return (
    list(value)?.items.flatMap((item) => [
      ...(atom(list(item)?.items[0]) === name ? [list(item)!] : []),
      ...descendants(item, name),
    ]) ?? []
  );
}
function point(value: Expr | undefined) {
  return mm(number(list(value)?.items[1]) ?? 0, number(list(value)?.items[2]) ?? 0);
}
function points(value: Expr | undefined) {
  return children(value, 'xy').map(point);
}
function coordinates(value: Expr | undefined) {
  const x = number(list(value)?.items[1]);
  const y = number(list(value)?.items[2]);
  return x === undefined || y === undefined
    ? undefined
    : { x, y, angle: number(list(value)?.items[3]) ?? 0 };
}
function vector3(value: Expr | undefined, fallback: { x: number; y: number; z: number }) {
  return {
    x: number(list(value)?.items[1]) ?? fallback.x,
    y: number(list(value)?.items[2]) ?? fallback.y,
    z: number(list(value)?.items[3]) ?? fallback.z,
  };
}
function transform(
  relative: { x: number; y: number },
  placement: { x: number; y: number; angle: number },
) {
  const radians = (placement.angle * Math.PI) / 180;
  return mm(
    placement.x + relative.x * Math.cos(radians) - relative.y * Math.sin(radians),
    placement.y + relative.x * Math.sin(radians) + relative.y * Math.cos(radians),
  );
}
function stable(path: string, value: string) {
  return createHash('sha256').update(`${path}:${value}`).digest('hex').slice(0, 24);
}
