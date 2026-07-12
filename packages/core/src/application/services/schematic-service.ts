import { createHash } from 'node:crypto';
import type { NormalizedNetlist, SchematicReadModel, SchematicSummary } from '@pcb/contracts';
import type { SchematicReaderPort } from '../ports/schematic-reader-port.js';

const coordinateKey = (scope: string, x: number, y: number) =>
  `${scope}:${x.toFixed(6)},${y.toFixed(6)}`;

export class SchematicService {
  public constructor(private readonly reader: SchematicReaderPort) {}

  public inspect(path: string): Promise<SchematicReadModel> {
    return this.reader.read(path);
  }

  public async netlist(path: string): Promise<NormalizedNetlist> {
    const model = await this.reader.read(path);
    const adjacency = new Map<string, Set<string>>();
    const wireByPoint = new Map<string, Set<string>>();
    const pins = model.symbols.flatMap((symbol) =>
      symbol.pins.flatMap((pin) =>
        pin.position
          ? [
              {
                point: coordinateKey(symbol.source.path, pin.position.x, pin.position.y),
                endpoint: {
                  symbolId: symbol.id,
                  reference: symbol.reference,
                  pinNumber: pin.number,
                  pinName: pin.name,
                  electricalType: pin.electricalType,
                },
              },
            ]
          : [],
      ),
    );
    const anchors = [
      ...model.wires.flatMap((wire) =>
        wire.points.map((position) => ({ scope: wire.source.path, position })),
      ),
      ...model.labels.map((label) => ({ scope: label.source.path, position: label.position })),
      ...model.junctions.map((junction) => ({
        scope: junction.source.path,
        position: junction.position,
      })),
      ...model.symbols.flatMap((symbol) =>
        symbol.pins.flatMap((pin) =>
          pin.position ? [{ scope: symbol.source.path, position: pin.position }] : [],
        ),
      ),
    ];
    for (const wire of model.wires) {
      for (let index = 1; index < wire.points.length; index += 1) {
        const start = wire.points[index - 1]!;
        const end = wire.points[index]!;
        const segmentPoints = anchors
          .filter(
            (candidate) =>
              candidate.scope === wire.source.path && onSegment(candidate.position, start, end),
          )
          .map((candidate) => candidate.position)
          .sort(
            (left, right) =>
              (left.x - start.x) ** 2 +
              (left.y - start.y) ** 2 -
              ((right.x - start.x) ** 2 + (right.y - start.y) ** 2),
          );
        for (let pointIndex = 1; pointIndex < segmentPoints.length; pointIndex += 1) {
          const left = coordinateKey(
            wire.source.path,
            segmentPoints[pointIndex - 1]!.x,
            segmentPoints[pointIndex - 1]!.y,
          );
          const right = coordinateKey(
            wire.source.path,
            segmentPoints[pointIndex]!.x,
            segmentPoints[pointIndex]!.y,
          );
          add(adjacency, left, right);
          add(adjacency, right, left);
          add(wireByPoint, left, wire.id);
          add(wireByPoint, right, wire.id);
        }
      }
    }

    const labels = new Map(
      model.labels.map((label) => [
        coordinateKey(label.source.path, label.position.x, label.position.y),
        label.name,
      ]),
    );
    const pointsByLabel = new Map<string, string[]>();
    for (const label of model.labels) {
      const point = coordinateKey(label.source.path, label.position.x, label.position.y);
      const connectionName =
        label.kind === 'global' ? label.name : `${label.source.path}:${label.name}`;
      const points = pointsByLabel.get(connectionName) ?? [];
      points.push(point);
      pointsByLabel.set(connectionName, points);
    }
    for (const points of pointsByLabel.values()) {
      for (const point of points.slice(1)) {
        add(adjacency, points[0]!, point);
        add(adjacency, point, points[0]!);
      }
    }
    const visited = new Set<string>();
    const nets: NormalizedNetlist['nets'] = [];

    for (const start of [...adjacency.keys()].sort()) {
      if (visited.has(start)) continue;
      const stack = [start];
      const points: string[] = [];
      while (stack.length > 0) {
        const point = stack.pop()!;
        if (visited.has(point)) continue;
        visited.add(point);
        points.push(point);
        stack.push(...(adjacency.get(point) ?? []));
      }
      const aliases = [
        ...new Set(
          points.map((point) => labels.get(point)).filter((name): name is string => Boolean(name)),
        ),
      ].sort();
      const endpoints = pins
        .filter((pin) => points.includes(pin.point))
        .map((pin) => pin.endpoint)
        .sort((a, b) =>
          `${a.reference}:${a.pinNumber}`.localeCompare(`${b.reference}:${b.pinNumber}`),
        );
      const wireIds = [
        ...new Set(points.flatMap((point) => [...(wireByPoint.get(point) ?? [])])),
      ].sort();
      const signature =
        [
          aliases.join(','),
          endpoints.map((endpoint) => `${endpoint.symbolId}.${endpoint.pinNumber}`).join(','),
          wireIds.join(','),
        ]
          .filter(Boolean)
          .join('|') || points[0]!;
      nets.push({
        id: `net:${createHash('sha256').update(signature).digest('hex').slice(0, 16)}`,
        name: aliases[0] ?? `N$${nets.length + 1}`,
        aliases,
        endpoints,
        wireIds,
      });
    }

    const connected = new Set(
      nets.flatMap((net) =>
        net.endpoints.map((endpoint) => `${endpoint.symbolId}:${endpoint.pinNumber}`),
      ),
    );
    const unconnectedPins = pins
      .map((pin) => pin.endpoint)
      .filter((endpoint) => !connected.has(`${endpoint.symbolId}:${endpoint.pinNumber}`));
    const diagnostics = model.diagnostics
      .filter((item) => item.severity !== 'info')
      .map((item) => ({
        code: item.code,
        severity: item.severity === 'error' ? ('error' as const) : ('warning' as const),
        message: item.message,
      }));
    return {
      schemaVersion: '1.0',
      sourcePath: model.sourcePath,
      sourceHash: model.sourceHash,
      nets,
      unconnectedPins,
      diagnostics,
    };
  }

  public async summary(path: string): Promise<SchematicSummary> {
    const model = await this.reader.read(path);
    const netlist = await this.netlist(path);
    const names = netlist.nets.map((net) => net.name);
    return {
      schemaVersion: '1.0',
      sourcePath: model.sourcePath,
      sourceHash: model.sourceHash,
      counts: {
        sheets: model.sheets.length,
        symbols: model.symbols.length,
        nets: netlist.nets.length,
        pins: model.symbols.reduce((sum, symbol) => sum + symbol.pins.length, 0),
        unconnectedPins: netlist.unconnectedPins.length,
      },
      powerRails: names.filter((name) => /^(GND|VCC|VDD|VSS|\+\d|PWR)/i.test(name)).sort(),
      interfaces: names.filter((name) => /^(USB|I2C|SPI|UART|CAN|ETH|JTAG)/i.test(name)).sort(),
      components: model.symbols
        .map((symbol) => ({
          id: symbol.id,
          reference: symbol.reference,
          value: symbol.value,
          libraryId: symbol.libraryId,
          pinCount: symbol.pins.length,
        }))
        .sort((a, b) => a.reference.localeCompare(b.reference)),
      unconnectedPins: netlist.unconnectedPins,
      diagnostics: model.diagnostics,
    };
  }
}

function add(map: Map<string, Set<string>>, key: string, value: string): void {
  const values = map.get(key) ?? new Set<string>();
  values.add(value);
  map.set(key, values);
}

function onSegment(
  point: { x: number; y: number },
  start: { x: number; y: number },
  end: { x: number; y: number },
): boolean {
  const cross = (point.y - start.y) * (end.x - start.x) - (point.x - start.x) * (end.y - start.y);
  if (Math.abs(cross) > 1e-6) return false;
  const dot = (point.x - start.x) * (end.x - start.x) + (point.y - start.y) * (end.y - start.y);
  const lengthSquared = (end.x - start.x) ** 2 + (end.y - start.y) ** 2;
  return dot >= -1e-6 && dot <= lengthSquared + 1e-6;
}
