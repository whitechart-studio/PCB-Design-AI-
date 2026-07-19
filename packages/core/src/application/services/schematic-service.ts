import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { schematicReferenceReportSchema } from '@pcb/contracts';
import type {
  NormalizedNetlist,
  SchematicHierarchyFinding,
  SchematicHierarchyReport,
  SchematicReadModel,
  SchematicReferenceReport,
  SchematicSummary,
} from '@pcb/contracts';
import type { SchematicReaderPort } from '../ports/schematic-reader-port.js';

const coordinateKey = (scope: string, x: number, y: number) =>
  `${scope}:${x.toFixed(6)},${y.toFixed(6)}`;

export class SchematicService {
  public constructor(
    private readonly reader: SchematicReaderPort,
    private readonly clock: () => Date = () => new Date(),
  ) {}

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

  public async reference(
    path: string,
    provenance: { source: string; license: string },
  ): Promise<SchematicReferenceReport> {
    const model = await this.reader.read(path);
    const netlist = await this.netlist(path);
    const orthogonalWireCount = model.wires.filter((wire) =>
      wire.points.slice(1).every((point, index) => {
        const previous = wire.points[index]!;
        return previous.x === point.x || previous.y === point.y;
      }),
    ).length;
    const diagonalWireCount = model.wires.length - orthogonalWireCount;
    const unsupportedConstructs = [
      ...new Set(
        model.diagnostics
          .filter((item) => item.code === 'SCH_UNSUPPORTED_CONSTRUCT')
          .map((item) => item.message),
      ),
    ].sort();
    const findings = model.diagnostics
      .filter((item) => item.severity !== 'info')
      .map((item) => ({
        code: item.code,
        severity: item.severity,
        location: { objectType: 'schematic', path: model.sourcePath },
        message: item.message,
        remediation:
          item.code === 'SCH_UNSUPPORTED_CONSTRUCT'
            ? 'Review the original KiCad source before using this reference as a generation fixture.'
            : 'Resolve the source diagnostic before approving the reference fixture.',
      }));
    return schematicReferenceReportSchema.parse({
      schemaVersion: '1.0',
      sourcePath: model.sourcePath,
      sourceHash: model.sourceHash,
      provenance: {
        source: provenance.source,
        license: provenance.license,
        importedAt: this.clock().toISOString(),
      },
      kicadVersion: model.kicadVersion,
      ...(model.drawingSheet ? { drawingSheet: model.drawingSheet } : {}),
      counts: {
        sheets: model.sheets.length,
        symbols: model.symbols.length,
        wires: model.wires.length,
        labels: model.labels.length,
        junctions: model.junctions.length,
        nets: netlist.nets.length,
      },
      layout: {
        orthogonalWireCount,
        diagonalWireCount,
        alignedColumns: alignedCoordinates(model.symbols.map((symbol) => symbol.position.x)),
        alignedRows: alignedCoordinates(model.symbols.map((symbol) => symbol.position.y)),
        repeatedChannels: repeatedChannels(netlist.nets.map((net) => net.name)),
      },
      functionalBlocks: functionalBlocks(model),
      netNames: netlist.nets.map((net) => net.name).sort(),
      unsupportedConstructs,
      findings,
    });
  }

  public async hierarchy(path: string): Promise<SchematicHierarchyReport> {
    const model = await this.reader.read(path);
    const netlist = await this.netlist(path);
    const rootSheet = model.sheets[0];
    const findings: SchematicHierarchyFinding[] = [];
    if (!rootSheet)
      return {
        schemaVersion: '1.0',
        sourcePath: model.sourcePath,
        sourceHash: model.sourceHash,
        valid: false,
        rootSheetId: 'missing-root',
        pageCount: 0,
        pageOrder: [],
        sheets: [],
        crossSheetNets: [],
        unresolvedCrossSheetLabels: [],
        findings: [
          {
            code: 'SCH_HIERARCHY_ROOT_MISSING',
            severity: 'error',
            message: 'Schematic read model does not contain a root sheet.',
            remediation: 'Regenerate or repair the KiCad schematic hierarchy root.',
          },
        ],
      };

    const duplicateSheetIds = duplicates(model.sheets.map((sheet) => sheet.id));
    for (const sheetId of duplicateSheetIds)
      findings.push({
        code: 'SCH_HIERARCHY_DUPLICATE_SHEET_ID',
        severity: 'error',
        sheetId,
        message: `Sheet ID ${sheetId} appears more than once.`,
        remediation: 'Regenerate the hierarchy with unique KiCad sheet UUIDs.',
      });
    const duplicateFiles = duplicates(model.sheets.map((sheet) => normalizePathKey(sheet.file)));
    for (const file of duplicateFiles)
      findings.push({
        code: 'SCH_HIERARCHY_DUPLICATE_SHEET_FILE',
        severity: 'warning',
        path: file,
        message: `Sheet file ${file} appears more than once in the hierarchy.`,
        remediation:
          'Confirm the repeated sheet file is intentional, or assign a unique child sheet file.',
      });

    const sheetsById = new Map(model.sheets.map((sheet) => [sheet.id, sheet]));
    const childrenByParent = new Map<string, SchematicReadModel['sheets']>();
    for (const sheet of model.sheets.slice(1)) {
      if (!sheet.parentId || !sheetsById.has(sheet.parentId)) {
        findings.push({
          code: 'SCH_HIERARCHY_ORPHAN_SHEET',
          severity: 'error',
          sheetId: sheet.id,
          path: sheet.file,
          message: `Sheet ${sheet.name} references missing parent ${sheet.parentId ?? '<none>'}.`,
          remediation: 'Repair the parent sheet reference before exporting or generating a PCB.',
        });
        continue;
      }
      const siblings = childrenByParent.get(sheet.parentId) ?? [];
      siblings.push(sheet);
      childrenByParent.set(sheet.parentId, siblings);
    }
    for (const siblings of childrenByParent.values())
      siblings.sort((left, right) =>
        `${left.name}:${left.file}:${left.id}`.localeCompare(
          `${right.name}:${right.file}:${right.id}`,
        ),
      );

    const pageOrder: string[] = [];
    const depths = new Map<string, number>();
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const walk = (sheetId: string, depth: number): void => {
      if (visiting.has(sheetId)) {
        findings.push({
          code: 'SCH_HIERARCHY_CYCLE',
          severity: 'error',
          sheetId,
          message: `Hierarchy cycle includes sheet ${sheetId}.`,
          remediation: 'Remove the cyclic sheet reference before KiCad export.',
        });
        return;
      }
      if (visited.has(sheetId)) return;
      visiting.add(sheetId);
      visited.add(sheetId);
      depths.set(sheetId, depth);
      pageOrder.push(sheetId);
      for (const child of childrenByParent.get(sheetId) ?? []) walk(child.id, depth + 1);
      visiting.delete(sheetId);
    };
    walk(rootSheet.id, 0);
    for (const sheet of model.sheets) {
      if (!visited.has(sheet.id))
        findings.push({
          code: 'SCH_HIERARCHY_UNREACHABLE_SHEET',
          severity: 'error',
          sheetId: sheet.id,
          path: sheet.file,
          message: `Sheet ${sheet.name} is not reachable from the root sheet.`,
          remediation:
            'Attach the sheet to the hierarchy root or remove the stale sheet declaration.',
        });
    }

    const sheetForPath = (sourcePath: string) => findSheetForSourcePath(model, sourcePath);
    const labelGroups = groupLabelsByName(model, sheetForPath);
    const crossSheetNets = [...labelGroups.values()]
      .filter((group) => group.sheetIds.size > 1)
      .map((group) => {
        const kinds = new Set(group.kinds);
        return {
          name: group.name,
          kind:
            kinds.size > 1
              ? ('mixed' as const)
              : kinds.has('global')
                ? ('global' as const)
                : ('hierarchical' as const),
          sheetIds: [...group.sheetIds].sort(),
          sheetFiles: [...group.sheetFiles].sort(),
          labelCount: group.labelCount,
          connectedByNetlist: netlist.nets.some((net) => net.aliases.includes(group.name)),
        };
      })
      .sort((left, right) => left.name.localeCompare(right.name));
    const unresolvedCrossSheetLabels = [...labelGroups.values()]
      .filter((group) => group.kinds.has('hierarchical') && group.sheetIds.size === 1)
      .map((group) => ({
        name: group.name,
        kind: 'hierarchical' as const,
        sheetId: [...group.sheetIds][0] ?? rootSheet.id,
        sheetFile: [...group.sheetFiles][0] ?? rootSheet.file,
        labelCount: group.labelCount,
      }))
      .sort((left, right) =>
        `${left.sheetFile}:${left.name}`.localeCompare(`${right.sheetFile}:${right.name}`),
      );
    for (const label of unresolvedCrossSheetLabels)
      findings.push({
        code: 'SCH_HIERARCHY_LABEL_UNRESOLVED',
        severity: 'warning',
        sheetId: label.sheetId,
        path: label.sheetFile,
        message: `Hierarchical label ${label.name} appears only on ${label.sheetFile}.`,
        remediation:
          'Add a matching sheet pin or cross-sheet label, or convert it to a local/global label as intended.',
      });

    const pageBySheetId = new Map(pageOrder.map((sheetId, index) => [sheetId, index + 1]));
    const reportSheets = model.sheets
      .map((sheet) => {
        const symbols = model.symbols.filter(
          (symbol) => sheetForPath(symbol.source.path).id === sheet.id,
        );
        const labels = model.labels.filter(
          (label) => sheetForPath(label.source.path).id === sheet.id,
        );
        return {
          id: sheet.id,
          name: sheet.name,
          file: sheet.file,
          ...(sheet.parentId ? { parentId: sheet.parentId } : {}),
          depth: depths.get(sheet.id) ?? 0,
          page: pageBySheetId.get(sheet.id) ?? pageOrder.length + 1,
          childSheetIds: (childrenByParent.get(sheet.id) ?? []).map((child) => child.id),
          componentCount: symbols.length,
          labelCount: labels.length,
          globalLabelCount: labels.filter((label) => label.kind === 'global').length,
          hierarchicalLabelCount: labels.filter((label) => label.kind === 'hierarchical').length,
        };
      })
      .sort((left, right) => left.page - right.page || left.name.localeCompare(right.name));

    return {
      schemaVersion: '1.0',
      sourcePath: model.sourcePath,
      sourceHash: model.sourceHash,
      valid: !findings.some((finding) => finding.severity === 'error'),
      rootSheetId: rootSheet.id,
      pageCount: pageOrder.length,
      pageOrder,
      sheets: reportSheets,
      crossSheetNets,
      unresolvedCrossSheetLabels,
      findings: findings.sort((left, right) =>
        `${left.severity}:${left.code}:${left.sheetId ?? ''}:${left.path ?? ''}`.localeCompare(
          `${right.severity}:${right.code}:${right.sheetId ?? ''}:${right.path ?? ''}`,
        ),
      ),
    };
  }
}

function alignedCoordinates(values: number[]): number[] {
  const counts = new Map<number, number>();
  for (const value of values) {
    const coordinate = Number(value.toFixed(2));
    counts.set(coordinate, (counts.get(coordinate) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([coordinate]) => coordinate)
    .sort((left, right) => left - right);
}

function repeatedChannels(names: string[]): Array<{ stem: string; members: string[] }> {
  const groups = new Map<string, string[]>();
  for (const name of names) {
    const match = /^(.*?)[_-]?(\d+)$/.exec(name);
    if (!match?.[1]) continue;
    const members = groups.get(match[1]) ?? [];
    members.push(name);
    groups.set(match[1], members);
  }
  return [...groups.entries()]
    .filter(([, members]) => members.length >= 2)
    .map(([stem, members]) => ({ stem, members: members.sort() }))
    .sort((left, right) => left.stem.localeCompare(right.stem));
}

function functionalBlocks(model: SchematicReadModel) {
  const definitions = [
    {
      id: 'input-interface',
      label: 'Input and connector interface',
      matches: (reference: string, libraryId: string) =>
        /^[JP]/.test(reference) || /Connector|USB/i.test(libraryId),
    },
    {
      id: 'control',
      label: 'Control and driver',
      matches: (reference: string, libraryId: string) =>
        /^U/.test(reference) || /Driver|Amplifier|MCU/i.test(libraryId),
    },
    {
      id: 'power-stage',
      label: 'Power stage and output filter',
      matches: (reference: string, libraryId: string) =>
        /^[QL]/.test(reference) || /MOSFET|Transistor|Inductor/i.test(libraryId),
    },
    {
      id: 'support',
      label: 'Passive and protection support',
      matches: (reference: string) => /^[RCD]/.test(reference),
    },
  ];
  return definitions.flatMap((definition) => {
    const references = model.symbols
      .filter((symbol) => definition.matches(symbol.reference.toUpperCase(), symbol.libraryId))
      .map((symbol) => symbol.reference)
      .sort();
    return references.length ? [{ id: definition.id, label: definition.label, references }] : [];
  });
}

type LabelGroup = {
  name: string;
  kinds: Set<'global' | 'hierarchical'>;
  sheetIds: Set<string>;
  sheetFiles: Set<string>;
  labelCount: number;
};

function add(map: Map<string, Set<string>>, key: string, value: string): void {
  const values = map.get(key) ?? new Set<string>();
  values.add(value);
  map.set(key, values);
}

function duplicates(values: string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated].sort();
}

function normalizePathKey(path: string): string {
  return path.replace(/\\/g, '/');
}

function findSheetForSourcePath(
  model: SchematicReadModel,
  sourcePath: string,
): SchematicReadModel['sheets'][number] {
  const normalizedSource = normalizePathKey(sourcePath);
  const rootSheet = model.sheets[0];
  const exact = model.sheets.find((sheet) => normalizePathKey(sheet.file) === normalizedSource);
  if (exact) return exact;
  const suffix = model.sheets.find((sheet) =>
    normalizedSource.endsWith(`/${normalizePathKey(sheet.file)}`),
  );
  if (suffix) return suffix;
  const byBasename = model.sheets.find((sheet) => basename(sheet.file) === basename(sourcePath));
  return byBasename ?? rootSheet!;
}

function groupLabelsByName(
  model: SchematicReadModel,
  sheetForPath: (sourcePath: string) => SchematicReadModel['sheets'][number],
): Map<string, LabelGroup> {
  const groups = new Map<string, LabelGroup>();
  for (const label of model.labels) {
    if (label.kind === 'local') continue;
    const sheet = sheetForPath(label.source.path);
    const group = groups.get(label.name) ?? {
      name: label.name,
      kinds: new Set<'global' | 'hierarchical'>(),
      sheetIds: new Set<string>(),
      sheetFiles: new Set<string>(),
      labelCount: 0,
    };
    group.kinds.add(label.kind);
    group.sheetIds.add(sheet.id);
    group.sheetFiles.add(sheet.file);
    group.labelCount += 1;
    groups.set(label.name, group);
  }
  return groups;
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
