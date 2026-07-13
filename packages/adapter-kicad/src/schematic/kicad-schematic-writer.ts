import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { SchematicIntent, SchematicWriteResult } from '@pcb/contracts';
import type { AssetWriterPort, SchematicWriterPort } from '@pcb/core';

type Point = { x: number; y: number };
type PinPlacement = { number: string; name: string; electricalType: string; relative: Point };

export class KicadSchematicWriter implements SchematicWriterPort {
  constructor(private readonly writer: AssetWriterPort) {}

  async write(intent: SchematicIntent, outputDirectory: string): Promise<SchematicWriteResult> {
    const root = rootSheet(intent);
    const writtenFiles: string[] = [];
    for (const sheet of intent.sheets) {
      const filePath = join(outputDirectory, sheet.file);
      await this.writer.writeText(filePath, renderSheet(intent, sheet.id, root.id));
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

function renderSheet(intent: SchematicIntent, sheetId: string, rootSheetId: string): string {
  const sheet = intent.sheets.find((candidate) => candidate.id === sheetId)!;
  const components = intent.components
    .filter((component) => component.sheetId === sheetId)
    .sort((left, right) => left.id.localeCompare(right.id));
  const placements = new Map(
    components.map((component, index) => [
      component.id,
      { x: 30 + (index % 4) * 45, y: 30 + Math.floor(index / 4) * 35 },
    ]),
  );
  const librarySymbols = renderLibrarySymbols(components);
  const symbols = components.map((component) =>
    renderComponent(component, placements.get(component.id)!),
  );
  const wiresAndLabels = renderConnections(intent, sheetId, placements);
  const childSheets =
    sheetId === rootSheetId
      ? intent.sheets
          .filter((candidate) => candidate.parentId === rootSheetId)
          .sort((left, right) => left.id.localeCompare(right.id))
          .map((child, index) => renderChildSheet(child, index))
      : [];
  return `${[
    '(kicad_sch',
    '  (version 20250114)',
    '  (generator "pcb-design-platform")',
    '  (generator_version "0.1.0")',
    `  (uuid "${stableUuid(sheet.id)}")`,
    '  (paper "A4")',
    librarySymbols,
    ...symbols,
    ...wiresAndLabels,
    ...childSheets,
    '  (sheet_instances',
    '    (path "/"',
    '      (page "1")))',
    '  (embedded_fonts no)',
    ')',
  ].join('\n')}\n`;
}

function renderLibrarySymbols(components: SchematicIntent['components']): string {
  const byLibraryId = new Map<string, PinPlacement[]>();
  for (const component of components) {
    const libraryId = libraryIdFor(component);
    const existing = byLibraryId.get(libraryId) ?? [];
    const byNumber = new Map(existing.map((pin) => [pin.number, pin]));
    for (const pin of pinPlacements(component)) byNumber.set(pin.number, pin);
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
        `      (symbol "${quote(`${libraryId}_1_1`)}"`,
        ...pins.map(
          (pin) =>
            `        (pin ${pin.electricalType} line (at ${pin.relative.x} ${pin.relative.y} 0) (length 2.54) (name "${quote(pin.name)}") (number "${quote(pin.number)}"))`,
        ),
        '      )',
        '    )',
      ].join('\n'),
    );
  return ['  (lib_symbols', ...rendered, '  )'].join('\n');
}

function renderComponent(component: SchematicIntent['components'][number], at: Point): string {
  return [
    '  (symbol',
    `    (lib_id "${quote(libraryIdFor(component))}")`,
    `    (at ${at.x} ${at.y} 0)`,
    `    (uuid "${stableUuid(component.id)}")`,
    `    (property "Reference" "${quote(component.reference)}")`,
    `    (property "Value" "${quote(component.value)}")`,
    `    (property "Footprint" "${quote(component.footprint.assetId ?? '')}")`,
    ...Object.entries(component.fields)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `    (property "${quote(key)}" "${quote(value)}")`),
    ...component.pins
      .sort((left, right) => left.number.localeCompare(right.number))
      .map(
        (pin) =>
          `    (pin "${quote(pin.number)}" (uuid "${stableUuid(`${component.id}:${pin.number}`)}"))`,
      ),
    '  )',
  ].join('\n');
}

function renderConnections(
  intent: SchematicIntent,
  sheetId: string,
  placements: Map<string, Point>,
): string[] {
  const components = new Map(intent.components.map((component) => [component.id, component]));
  const nets = new Map(intent.nets.map((net) => [net.id, net]));
  return intent.connections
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
        const pin = pinPlacements(component).find(
          (candidate) => candidate.number === endpoint.pinNumber,
        );
        if (!pin) return [];
        const at = placements.get(component.id)!;
        const pinPosition = { x: at.x + pin.relative.x, y: at.y + pin.relative.y };
        const labelPosition = {
          x: pinPosition.x + (pin.relative.x <= 0 ? -8 : 8),
          y: pinPosition.y,
        };
        const net = nets.get(connection.netId);
        const name = net?.name ?? connection.netId;
        return [
          `  (wire (pts (xy ${pinPosition.x} ${pinPosition.y}) (xy ${labelPosition.x} ${labelPosition.y})) (uuid "${stableUuid(`${connection.id}:${endpoint.componentId}:${endpoint.pinNumber}:wire`)}"))`,
          `  (global_label "${quote(name)}" (at ${labelPosition.x} ${labelPosition.y}) (uuid "${stableUuid(`${connection.id}:${endpoint.componentId}:${endpoint.pinNumber}:label:${endpointIndex}`)}"))`,
        ];
      }),
    );
}

function renderChildSheet(sheet: SchematicIntent['sheets'][number], index: number): string {
  const x = 30 + (index % 3) * 45;
  const y = 120 + Math.floor(index / 3) * 30;
  return [
    '  (sheet',
    `    (at ${x} ${y})`,
    '    (size 32 18)',
    `    (uuid "${stableUuid(sheet.id)}")`,
    `    (property "Sheetname" "${quote(sheet.name)}")`,
    `    (property "Sheetfile" "${quote(sheet.file)}"))`,
  ].join('\n');
}

function pinPlacements(component: SchematicIntent['components'][number]): PinPlacement[] {
  const sorted = [...component.pins].sort((left, right) => left.number.localeCompare(right.number));
  const midpoint = (sorted.length - 1) / 2;
  return sorted.map((pin, index) => ({
    number: pin.number,
    name: pin.name ?? pin.number,
    electricalType: pin.electricalType ?? 'passive',
    relative: { x: index % 2 === 0 ? -5 : 5, y: Number(((index - midpoint) * 5).toFixed(2)) },
  }));
}

function libraryIdFor(component: SchematicIntent['components'][number]): string {
  return (
    component.fields['KiCadSymbol'] ??
    component.fields['kicadSymbol'] ??
    component.symbol.assetId ??
    component.value ??
    component.id
  );
}

function rootSheet(intent: SchematicIntent): SchematicIntent['sheets'][number] {
  return intent.sheets.find((sheet) => !sheet.parentId) ?? intent.sheets[0]!;
}

function stableUuid(value: string): string {
  const hash = createHash('sha256').update(value).digest('hex').slice(0, 32);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
}

function quote(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}
