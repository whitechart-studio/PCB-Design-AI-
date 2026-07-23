import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { SchematicIntent, SchematicWritePreview, SchematicWriteResult } from '@pcb/contracts';
import type { AssetWriterPort, SchematicWriterPort } from '@pcb/core';

type Point = { x: number; y: number };
type ComponentPlacement = SchematicWritePreview['placementPlan']['componentPlacements'][number];
type PinPlacement = ComponentPlacement['pinPlacements'][number];
type WriterComponentPlacement = {
  x: number;
  y: number;
  libraryId?: string;
  pinPlacements: PinPlacement[];
};
type NetRoute = SchematicWritePreview['wiringPlan']['netRoutes'][number];
type SheetPort = SchematicWritePreview['hierarchyPlan']['sheetPorts'][number];
const childSheetWidthMm = 40;

export class KicadSchematicWriter implements SchematicWriterPort {
  constructor(private readonly writer: AssetWriterPort) {}

  async write(
    intent: SchematicIntent,
    outputDirectory: string,
    preview?: SchematicWritePreview,
  ): Promise<SchematicWriteResult> {
    const root = rootSheet(intent);
    const writtenFiles: string[] = [];
    for (const sheet of intent.sheets) {
      const filePath = join(outputDirectory, sheet.file);
      await this.writer.writeText(filePath, renderSheet(intent, sheet.id, preview));
      writtenFiles.push(filePath);
    }
    return {
      schemaVersion: '1.0',
      intentId: intent.id,
      rootPath: join(outputDirectory, root.file),
      writtenFiles: writtenFiles.sort(),
      deterministic: true,
    };
  }
}

function renderSheet(
  intent: SchematicIntent,
  sheetId: string,
  preview?: SchematicWritePreview,
): string {
  const sheet = intent.sheets.find((candidate) => candidate.id === sheetId)!;
  const components = intent.components
    .filter((component) => component.sheetId === sheetId)
    .sort((left, right) => left.id.localeCompare(right.id));
  const placements = componentPlacements(components, sheetId, preview);
  const sheetPorts = hierarchyPorts(intent, preview);
  const librarySymbols = renderLibrarySymbols(components, placements);
  const symbols = components.map((component) =>
    renderComponent(component, placements.get(component.id)!),
  );
  const wiresLabelsAndNoConnects = renderConnections(
    intent,
    sheetId,
    placements,
    preview,
    sheetPorts,
  );
  const sheetPortConnections = renderSheetPortConnections(intent, sheetId, sheetPorts, preview);
  const childSheets = intent.sheets
    .filter((candidate) => candidate.parentId === sheetId)
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((child, index) =>
      renderChildSheet(
        child,
        index,
        sheetPorts.filter((port) => port.sheetId === child.id),
      ),
    );
  return `${[
    '(kicad_sch',
    '  (version 20250114)',
    '  (generator "pcb-design-platform")',
    '  (generator_version "0.1.0")',
    `  (uuid "${stableUuid(sheet.id)}")`,
    `  (paper "${quote(drawingSheetFor(intent).paper)}")`,
    renderTitleBlock(intent, sheet),
    librarySymbols,
    ...symbols,
    ...wiresLabelsAndNoConnects,
    ...sheetPortConnections,
    ...childSheets,
    '  (sheet_instances',
    '    (path "/"',
    `      (page "${sheetPage(intent, sheet.id)}"))`,
    '  )',
    '  (embedded_fonts no)',
    ')',
  ].join('\n')}\n`;
}

function renderTitleBlock(
  intent: SchematicIntent,
  sheet: SchematicIntent['sheets'][number],
): string {
  const drawingSheet = drawingSheetFor(intent);
  const comments = Object.entries({
    ...(drawingSheet.project ? { Project: drawingSheet.project } : {}),
    ...(drawingSheet.engineer ? { Engineer: drawingSheet.engineer } : {}),
    ...(drawingSheet.sourceRevision ? { SourceRevision: drawingSheet.sourceRevision } : {}),
    ...(drawingSheet.template ? { Worksheet: drawingSheet.template } : {}),
    Sheet: sheet.name,
    SheetCount: String(orderedSheets(intent).length),
    SheetPage: sheetPage(intent, sheet.id),
    ...drawingSheet.fields,
  })
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(0, 9);
  const fields: string[] = [
    ['title', drawingSheet.title ?? intent.title],
    ...(drawingSheet.date ? [['date', drawingSheet.date] as const] : []),
    ...(drawingSheet.revision ? [['rev', drawingSheet.revision] as const] : []),
    ...(drawingSheet.company ? [['company', drawingSheet.company] as const] : []),
  ].map(([key, value]) => `    (${key} "${quote(value)}")`);
  return [
    '  (title_block',
    ...fields,
    ...comments.map(
      ([key, value], index) => `    (comment ${index + 1} "${quote(`${key}: ${value}`)}")`,
    ),
    '  )',
  ].join('\n');
}

function componentPlacements(
  components: SchematicIntent['components'],
  sheetId: string,
  preview?: SchematicWritePreview,
): Map<string, WriterComponentPlacement> {
  const fromPreview = new Map(
    (preview?.placementPlan.componentPlacements ?? [])
      .filter((placement) => placement.sheetId === sheetId)
      .map((placement) => [
        placement.componentId,
        {
          x: placement.xMm,
          y: placement.yMm,
          ...(placement.libraryId ? { libraryId: placement.libraryId } : {}),
          pinPlacements: placement.pinPlacements,
        },
      ]),
  );
  if (components.every((component) => fromPreview.has(component.id))) return fromPreview;
  return new Map(
    components.map((component, index) => [
      component.id,
      {
        x: 30 + (index % 4) * 45,
        y: 30 + Math.floor(index / 4) * 35,
        pinPlacements: generatedPinPlacements(component),
      },
    ]),
  );
}

function drawingSheetFor(intent: SchematicIntent): NonNullable<SchematicIntent['drawingSheet']> {
  return intent.drawingSheet ?? { paper: 'A4', fields: {} };
}

function renderLibrarySymbols(
  components: SchematicIntent['components'],
  placements: Map<string, WriterComponentPlacement>,
): string {
  const byLibraryId = new Map<string, PinPlacement[]>();
  for (const component of components) {
    const placement = placements.get(component.id);
    const libraryId = libraryIdFor(component, placement);
    const existing = byLibraryId.get(libraryId) ?? [];
    const byNumber = new Map(existing.map((pin) => [pin.number, pin]));
    for (const pin of placement?.pinPlacements ?? generatedPinPlacements(component))
      byNumber.set(pin.number, pin);
    byLibraryId.set(
      libraryId,
      [...byNumber.values()].sort((left, right) => left.number.localeCompare(right.number)),
    );
  }
  const rendered = [...byLibraryId]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([libraryId, pins]) =>
      [
        `    (symbol "${quote(libraryId)}"`,
        '      (exclude_from_sim no)',
        '      (in_bom yes)',
        '      (on_board yes)',
        '      (property "Reference" "U"',
        '        (at 0 0 0)',
        '        (show_name no)',
        '        (effects (font (size 1.27 1.27))))',
        '      (property "Value" ""',
        '        (at 0 2.54 0)',
        '        (show_name no)',
        '        (effects (font (size 1.27 1.27))))',
        `      (symbol "${quote(`${symbolBaseName(libraryId)}_1_1`)}"`,
        ...pins.map((pin) => renderLibraryPin(pin)),
        '      )',
        '    )',
      ].join('\n'),
    );
  return ['  (lib_symbols', ...rendered, '  )'].join('\n');
}

function renderComponent(
  component: SchematicIntent['components'][number],
  at: WriterComponentPlacement,
): string {
  const properties = [
    ['Reference', component.reference, { x: at.x, y: at.y - 7.62, hide: false }],
    ['Value', component.value, { x: at.x, y: at.y + 7.62, hide: false }],
    ['Footprint', component.footprint.assetId ?? '', { x: at.x, y: at.y + 10.16, hide: true }],
    ...Object.entries(component.fields)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(
        ([key, value], index) =>
          [key, value, { x: at.x, y: at.y + 12.7 + index * 2.54, hide: true }] as const,
      ),
  ] as const;
  return [
    '  (symbol',
    `    (lib_id "${quote(libraryIdFor(component, at))}")`,
    `    (at ${at.x} ${at.y} 0)`,
    '    (unit 1)',
    '    (exclude_from_sim no)',
    '    (in_bom yes)',
    '    (on_board yes)',
    '    (dnp no)',
    `    (uuid "${stableUuid(component.id)}")`,
    ...properties.map(([key, value, propertyAt]) =>
      renderProperty(key, value, propertyAt.x, propertyAt.y, propertyAt.hide),
    ),
    ...at.pinPlacements
      .sort((left, right) => left.number.localeCompare(right.number))
      .map(
        (pin) =>
          `    (pin "${quote(pin.number)}" (uuid "${stableUuid(`${component.id}:${pin.number}`)}"))`,
      ),
    '  )',
  ].join('\n');
}

function renderLibraryPin(pin: PinPlacement): string {
  return [
    `        (pin ${pin.electricalType} line`,
    `          (at ${pin.xMm} ${pin.yMm} ${pin.angleDeg})`,
    `          (length ${pin.lengthMm})`,
    `          (name "${quote(pin.name)}"`,
    '            (effects (font (size 1.27 1.27))))',
    `          (number "${quote(pin.number)}"`,
    '            (effects (font (size 1.27 1.27))))',
    '        )',
  ].join('\n');
}

function renderProperty(key: string, value: string, x: number, y: number, hide: boolean): string {
  return [
    `    (property "${quote(key)}" "${quote(value)}"`,
    `      (at ${x} ${y} 0)`,
    ...(hide ? ['      (hide yes)'] : []),
    '      (show_name no)',
    '      (effects (font (size 1.27 1.27))))',
  ].join('\n');
}

function renderConnections(
  intent: SchematicIntent,
  sheetId: string,
  placements: Map<string, WriterComponentPlacement>,
  preview?: SchematicWritePreview,
  sheetPorts: SheetPort[] = [],
): string[] {
  const components = new Map(intent.components.map((component) => [component.id, component]));
  const nets = new Map(intent.nets.map((net) => [net.id, net]));
  const routes = new Map(preview?.wiringPlan.netRoutes.map((route) => [route.netId, route]));
  const connections = intent.connections
    .filter((connection) =>
      connection.endpoints.some(
        (endpoint) => components.get(endpoint.componentId)?.sheetId === sheetId,
      ),
    )
    .sort((left, right) => left.id.localeCompare(right.id))
    .flatMap((connection) =>
      connection.endpoints.flatMap((endpoint, endpointIndex) => {
        const component = components.get(endpoint.componentId);
        if (!component || component.sheetId !== sheetId) return [];
        const placement = placements.get(component.id)!;
        const pin = placement.pinPlacements.find(
          (candidate) => candidate.number === endpoint.pinNumber,
        );
        if (!pin) return [];
        const pinPosition = { x: placement.x + pin.xMm, y: placement.y + pin.yMm };
        const labelPosition = outwardLabelPosition(pin, pinPosition);
        const net = nets.get(connection.netId);
        const name = net?.name ?? connection.netId;
        const route =
          routes.get(connection.netId) ?? fallbackRoute(net, connection.endpoints.length);
        const boundaryPort = sheetPorts.find(
          (port) => port.sheetId === sheetId && port.netId === connection.netId,
        );
        return [
          renderWire(
            pinPosition,
            labelPosition,
            stableUuid(`${connection.id}:${endpoint.componentId}:${endpoint.pinNumber}:wire`),
          ),
          boundaryPort
            ? renderHierarchicalLabel(
                name,
                boundaryPort.direction,
                labelPosition,
                stableUuid(
                  `${connection.id}:${endpoint.componentId}:${endpoint.pinNumber}:hierarchical-label:${endpointIndex}`,
                ),
              )
            : renderRouteLabel(
                name,
                route,
                labelPosition,
                stableUuid(
                  `${connection.id}:${endpoint.componentId}:${endpoint.pinNumber}:label:${endpointIndex}`,
                ),
              ),
        ];
      }),
    );
  const noConnects = intent.components
    .filter((component) => component.sheetId === sheetId)
    .flatMap((component) =>
      component.pins
        .filter((pin) => pin.noConnect)
        .flatMap((pin) => {
          const placement = placements.get(component.id);
          const pinPlacement = placement?.pinPlacements.find(
            (candidate) => candidate.number === pin.number,
          );
          if (!pinPlacement || !placement) return [];
          const position = {
            x: placement.x + pinPlacement.xMm,
            y: placement.y + pinPlacement.yMm,
          };
          return [
            `  (no_connect (at ${position.x} ${position.y}) (uuid "${stableUuid(`${component.id}:${pin.number}:no-connect`)}"))`,
          ];
        }),
    );
  return [...connections, ...noConnects];
}

function outwardLabelPosition(pin: PinPlacement, pinPosition: Point): Point {
  const radians = (normalizedAngle(pin.angleDeg) * Math.PI) / 180;
  const distanceMm = 8;
  return {
    x: roundMm(pinPosition.x - Math.cos(radians) * distanceMm),
    y: roundMm(pinPosition.y - Math.sin(radians) * distanceMm),
  };
}

function renderSheetPortConnections(
  intent: SchematicIntent,
  sheetId: string,
  sheetPorts: SheetPort[],
  preview?: SchematicWritePreview,
): string[] {
  const nets = new Map(intent.nets.map((net) => [net.id, net]));
  const routes = new Map(preview?.wiringPlan.netRoutes.map((route) => [route.netId, route]));
  return sheetPorts
    .filter((port) => port.parentSheetId === sheetId)
    .flatMap((port) => {
      const pinPosition = { x: port.xMm, y: port.yMm };
      const labelPosition = { x: port.xMm + (port.side === 'left' ? -8 : 8), y: port.yMm };
      const net = nets.get(port.netId);
      const route = routes.get(port.netId) ?? fallbackRoute(net, 2);
      return [
        renderWire(
          pinPosition,
          labelPosition,
          stableUuid(`${port.sheetId}:${port.netId}:port-wire`),
        ),
        renderRouteLabel(
          port.name,
          route,
          labelPosition,
          stableUuid(`${port.sheetId}:${port.netId}:port-label`),
        ),
      ];
    });
}

function renderWire(from: Point, to: Point, uuid: string): string {
  const elbow = { x: to.x, y: from.y };
  const points =
    elbow.x === to.x && elbow.y === to.y
      ? [from, to]
      : elbow.x === from.x && elbow.y === from.y
        ? [from, to]
        : [from, elbow, to];
  return `  (wire (pts ${points.map((point) => `(xy ${point.x} ${point.y})`).join(' ')}) (uuid "${uuid}"))`;
}

function renderRouteLabel(name: string, route: NetRoute, at: Point, uuid: string): string {
  const domain =
    route.style === 'power-symbol'
      ? 'power'
      : route.style === 'ground-symbol'
        ? 'ground'
        : 'signal';
  const label =
    route.style === 'local-label'
      ? renderLocalLabel(name, at, uuid)
      : renderGlobalLabel(name, at, uuid);
  return [
    label,
    `  (text "NetDomain: ${domain}" (at ${at.x} ${Number((at.y + 1.27).toFixed(2))} 0) (effects (font (size 1.27 1.27)) hide) (uuid "${stableUuid(`${uuid}:domain`)}"))`,
  ].join('\n');
}

function renderLocalLabel(name: string, at: Point, uuid: string): string {
  return [
    `  (label "${quote(name)}"`,
    `    (at ${at.x} ${at.y} 0)`,
    '    (effects (font (size 1.27 1.27)) (justify left))',
    `    (uuid "${uuid}")`,
    '  )',
  ].join('\n');
}

function renderGlobalLabel(name: string, at: Point, uuid: string): string {
  return [
    `  (global_label "${quote(name)}"`,
    '    (shape input)',
    `    (at ${at.x} ${at.y} 0)`,
    '    (effects (font (size 1.27 1.27)) (justify left))',
    `    (uuid "${uuid}")`,
    '  )',
  ].join('\n');
}

function renderHierarchicalLabel(
  name: string,
  direction: SheetPort['direction'],
  at: Point,
  uuid: string,
): string {
  return [
    `  (hierarchical_label "${quote(name)}"`,
    `    (shape ${pinShape(direction)})`,
    `    (at ${at.x} ${at.y} 0)`,
    '    (effects (font (size 1.27 1.27)) (justify left))',
    `    (uuid "${uuid}")`,
    '  )',
  ].join('\n');
}

function fallbackRoute(
  net: SchematicIntent['nets'][number] | undefined,
  endpointCount: number,
): NetRoute {
  const domain = net?.domain ?? 'signal';
  const style =
    domain === 'power'
      ? 'power-symbol'
      : domain === 'ground'
        ? 'ground-symbol'
        : endpointCount > 3
          ? 'global-label'
          : endpointCount > 2
            ? 'local-label'
            : 'orthogonal-wire';
  return {
    netId: net?.id ?? 'net:unknown',
    name: net?.name ?? 'UNKNOWN',
    domain,
    style,
    segmentCount: endpointCount,
    junctionCount: endpointCount > 2 ? endpointCount - 2 : 0,
    reason: 'Fallback route inferred by the KiCad writer.',
  };
}

function renderChildSheet(
  sheet: SchematicIntent['sheets'][number],
  index: number,
  ports: SheetPort[],
): string {
  const x = 30 + (index % 3) * 45;
  const y = 120 + Math.floor(index / 3) * 30;
  const height = Math.max(18, 10 + ports.length * 5);
  return [
    '  (sheet',
    `    (at ${x} ${y})`,
    `    (size ${childSheetWidthMm} ${height})`,
    `    (uuid "${stableUuid(sheet.id)}")`,
    `    (property "Sheetname" "${quote(sheet.name)}")`,
    `    (property "Sheetfile" "${quote(sheet.file)}")`,
    ...ports.map((port, portIndex) =>
      renderSheetPin(
        port,
        {
          x: port.side === 'left' ? x : x + childSheetWidthMm,
          y: Number((y + 5 + portIndex * 5).toFixed(2)),
        },
        stableUuid(`${sheet.id}:${port.netId}:sheet-pin`),
      ),
    ),
    '  )',
  ].join('\n');
}

function renderSheetPin(port: SheetPort, at: Point, uuid: string): string {
  return [
    `    (pin "${quote(port.name)}" ${pinShape(port.direction)}`,
    `      (at ${at.x} ${at.y} ${port.side === 'left' ? 180 : 0})`,
    '      (effects (font (size 1.27 1.27)))',
    `      (uuid "${uuid}")`,
    '    )',
  ].join('\n');
}

function hierarchyPorts(intent: SchematicIntent, preview?: SchematicWritePreview): SheetPort[] {
  if (preview) return preview.hierarchyPlan.sheetPorts;
  const componentSheetIds = new Map(
    intent.components.map((component) => [component.id, component.sheetId]),
  );
  return intent.sheets
    .filter((sheet) => sheet.parentId)
    .flatMap((sheet): SheetPort[] => {
      const descendantSheetIds = descendantSheetIdsFor(intent, sheet.id);
      const siblings = intent.sheets
        .filter((candidate) => candidate.parentId === sheet.parentId)
        .sort((left, right) => left.id.localeCompare(right.id));
      const index = siblings.findIndex((candidate) => candidate.id === sheet.id);
      const x = 30 + (index % 3) * 45;
      const y = 120 + Math.floor(index / 3) * 30;
      return intent.nets
        .flatMap((net) => {
          const endpointSheetIds = intent.connections
            .filter((connection) => connection.netId === net.id)
            .flatMap((connection) =>
              connection.endpoints.flatMap((endpoint) => {
                const sheetId = componentSheetIds.get(endpoint.componentId);
                return sheetId ? [sheetId] : [];
              }),
            );
          const hasInsideEndpoint = endpointSheetIds.some((sheetId) =>
            descendantSheetIds.has(sheetId),
          );
          const hasOutsideEndpoint = endpointSheetIds.some(
            (sheetId) => !descendantSheetIds.has(sheetId),
          );
          if (!hasInsideEndpoint || !hasOutsideEndpoint) return [];
          const direction = sheetPortDirection(net.domain);
          const side = sheetPortSide(direction);
          return [
            {
              sheetId: sheet.id,
              parentSheetId: sheet.parentId!,
              netId: net.id,
              name: net.name,
              direction,
              side,
              xMm: side === 'left' ? x : x + childSheetWidthMm,
              yMm: y,
              reason: `Net ${net.name} crosses the ${sheet.name} sheet boundary.`,
            },
          ];
        })
        .sort(
          (left, right) =>
            left.name.localeCompare(right.name) || left.netId.localeCompare(right.netId),
        )
        .map((port, portIndex) => ({
          ...port,
          yMm: Number((y + 5 + portIndex * 5).toFixed(2)),
        }));
    })
    .sort(
      (left, right) =>
        left.parentSheetId.localeCompare(right.parentSheetId) ||
        left.sheetId.localeCompare(right.sheetId) ||
        left.name.localeCompare(right.name) ||
        left.netId.localeCompare(right.netId),
    );
}

function descendantSheetIdsFor(intent: SchematicIntent, sheetId: string): Set<string> {
  const result = new Set<string>([sheetId]);
  const visit = (parentId: string): void => {
    for (const child of intent.sheets.filter((sheet) => sheet.parentId === parentId)) {
      result.add(child.id);
      visit(child.id);
    }
  };
  visit(sheetId);
  return result;
}

function sheetPortDirection(
  domain: SchematicIntent['nets'][number]['domain'],
): SheetPort['direction'] {
  if (domain === 'power' || domain === 'clock' || domain === 'reset' || domain === 'interface')
    return 'input';
  return 'bidirectional';
}

function sheetPortSide(direction: SheetPort['direction']): SheetPort['side'] {
  return direction === 'input' ? 'left' : 'right';
}

function pinShape(direction: SheetPort['direction']): string {
  return direction === 'bidirectional' ? 'bidirectional' : direction;
}

function generatedPinPlacements(component: SchematicIntent['components'][number]): PinPlacement[] {
  const sorted = [...component.pins].sort((left, right) => left.number.localeCompare(right.number));
  const midpoint = (sorted.length - 1) / 2;
  return sorted.map((pin, index) => {
    const xMm = index % 2 === 0 ? -5 : 5;
    const yMm = Number(((index - midpoint) * 5).toFixed(2));
    return {
      number: pin.number,
      name: pin.name ?? pin.number,
      electricalType: pin.electricalType ?? 'passive',
      hidden: false,
      xMm,
      yMm,
      angleDeg: xMm <= 0 ? 0 : 180,
      lengthMm: 2.54,
      graphicEndXmm: Number((xMm + (xMm <= 0 ? 2.54 : -2.54)).toFixed(2)),
      graphicEndYmm: yMm,
      source: 'intent-generated',
    };
  });
}

function libraryIdFor(
  component: SchematicIntent['components'][number],
  placement?: WriterComponentPlacement,
): string {
  if (placement?.libraryId) return placement.libraryId;
  const explicit = component.fields['KiCadSymbol'] ?? component.fields['kicadSymbol'];
  if (explicit) return explicit;
  const assetId = component.symbol.assetId;
  if (assetId?.startsWith('symbol:')) return `Generated:${assetId.slice('symbol:'.length)}`;
  return assetId ?? component.value ?? component.id;
}

function symbolBaseName(libraryId: string): string {
  return libraryId.split(':').at(-1) ?? libraryId;
}

function rootSheet(intent: SchematicIntent): SchematicIntent['sheets'][number] {
  return intent.sheets.find((sheet) => !sheet.parentId) ?? intent.sheets[0]!;
}

function sheetPage(intent: SchematicIntent, sheetId: string): string {
  const index = orderedSheets(intent).findIndex((sheet) => sheet.id === sheetId);
  return String(index + 1);
}

function orderedSheets(intent: SchematicIntent): SchematicIntent['sheets'] {
  const ordered: SchematicIntent['sheets'] = [];
  const roots = intent.sheets
    .filter((sheet) => !sheet.parentId)
    .sort((left, right) => left.id.localeCompare(right.id));
  const visit = (sheet: SchematicIntent['sheets'][number]) => {
    ordered.push(sheet);
    for (const child of intent.sheets
      .filter((candidate) => candidate.parentId === sheet.id)
      .sort((left, right) => left.id.localeCompare(right.id)))
      visit(child);
  };
  for (const root of roots) visit(root);
  return ordered;
}

function stableUuid(value: string): string {
  const bytes = Buffer.from(createHash('sha256').update(value).digest().subarray(0, 16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hash = bytes.toString('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
}

function quote(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function normalizedAngle(angleDeg: number): number {
  return ((angleDeg % 360) + 360) % 360;
}

function roundMm(value: number): number {
  return Number(value.toFixed(2));
}
