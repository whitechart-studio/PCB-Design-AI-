import {
  schematicWritePreviewSchema,
  schematicWriteResultSchema,
  type SchematicKnowledgeCatalog,
  type SchematicIntent,
  type SchematicIntentFinding,
  type SchematicWritePreview,
  type SchematicWriteResult,
  type SymbolCatalogRecord,
} from '@pcb/contracts';
import type { SchematicKnowledgeStorePort } from '../ports/schematic-knowledge-store-port.js';
import type { SchematicWriterPort } from '../ports/schematic-writer-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';
import { parseSchematicIntent, validateSchematicIntent } from './schematic-intent-service.js';
import {
  resolveIntentSymbols,
  symbolResolutionFindingsForPreview,
} from './schematic-symbol-resolution-service.js';
import { previewProductionQuality } from './schematic-production-quality.js';

export class SchematicWriteService {
  constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly writer: SchematicWriterPort,
    private readonly symbolStore?: SchematicKnowledgeStorePort,
  ) {}

  async writeKicad(
    intentPath: string,
    outputDirectory: string,
    options: SchematicWriteOptions = {},
  ): Promise<SchematicWriteResult> {
    const intent = parseSchematicIntent(await this.documents.load(intentPath));
    const preview = buildWritePreview(intent, await this.optionalSymbolCatalog(), options);
    if (!preview.valid)
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        `Cannot write invalid schematic intent ${intent.id}.`,
        'Run pcb schematic intent validate and resolve blocking findings first.',
      );
    return schematicWriteResultSchema.parse({
      ...(await this.writer.write(intent, outputDirectory, preview)),
      preview,
    });
  }

  async previewKicad(
    intentPath: string,
    options: SchematicWriteOptions = {},
  ): Promise<SchematicWritePreview> {
    return buildWritePreview(
      parseSchematicIntent(await this.documents.load(intentPath)),
      await this.optionalSymbolCatalog(),
      options,
    );
  }

  private optionalSymbolCatalog(): Promise<SchematicKnowledgeCatalog | undefined> {
    return this.symbolStore?.catalog() ?? Promise.resolve(undefined);
  }
}

export function buildWritePreview(
  intent: SchematicIntent,
  symbolCatalog?: SchematicKnowledgeCatalog,
  options: SchematicWriteOptions = {},
): SchematicWritePreview {
  const symbolResolutionReport = symbolCatalog
    ? resolveIntentSymbols(intent, symbolCatalog)
    : undefined;
  const resolvedSymbolsByComponent = resolvedSymbolRecordsByComponent(
    symbolCatalog,
    symbolResolutionReport,
  );
  const placementPlan = buildPlacementPlan(intent, resolvedSymbolsByComponent);
  const wiringPlan = buildWiringPlan(intent);
  const hierarchyPlan = buildHierarchyPlan(intent);
  const drawingSheet = resolveDrawingSheet(intent);
  const symbolResolutionFindings = symbolResolutionReport
    ? symbolResolutionFindingsForPreview(symbolResolutionReport)
    : [];
  const findings = [
    ...validateSchematicIntent(intent),
    ...symbolResolutionFindings,
    ...validateWriteStructure(intent),
    ...validateDrawingSheet(intent, drawingSheet),
    ...validateSymbolPinCoverage(intent, resolvedSymbolsByComponent),
    ...validatePlacementPlan(placementPlan, drawingSheet),
    ...validateWiringPlan(intent, wiringPlan),
    ...validateProductionGeometry(placementPlan, options),
  ];
  const root = rootSheet(intent);
  const preview = {
    schemaVersion: '1.0',
    intentId: intent.id,
    valid: !findings.some((finding) => finding.severity === 'error'),
    rootSheetId: root.id,
    drawingSheet,
    sheets: intent.sheets
      .map((sheet) => ({
        id: sheet.id,
        name: sheet.name,
        file: sheet.file,
        ...(sheet.parentId ? { parentId: sheet.parentId } : {}),
        componentCount: intent.components.filter((component) => component.sheetId === sheet.id)
          .length,
        childSheetCount: intent.sheets.filter((candidate) => candidate.parentId === sheet.id)
          .length,
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
    componentCount: intent.components.length,
    netCount: intent.nets.length,
    connectionCount: intent.connections.length,
    placementPlan,
    wiringPlan,
    hierarchyPlan,
    findings,
  } satisfies Omit<SchematicWritePreview, 'productionQuality'>;
  return schematicWritePreviewSchema.parse({
    ...preview,
    productionQuality: previewProductionQuality(intent, preview),
  });
}

type PlacementPlan = SchematicWritePreview['placementPlan'];
type ComponentPlacement = PlacementPlan['componentPlacements'][number];
type PinPlacement = ComponentPlacement['pinPlacements'][number];
type WiringPlan = SchematicWritePreview['wiringPlan'];
type NetRoute = WiringPlan['netRoutes'][number];
type HierarchyPlan = SchematicWritePreview['hierarchyPlan'];
type SheetPort = HierarchyPlan['sheetPorts'][number];
type ResolvedDrawingSheet = SchematicWritePreview['drawingSheet'];
export type SchematicWriteOptions = {
  production?: boolean;
};

const gridMm = 2.54;
const regionX: Record<ComponentPlacement['region'], number> = {
  'left-edge': 20,
  'top-rail': 60,
  'center-control': 100,
  'bottom-ground': 140,
  'right-output': 180,
};
const regionBaseY: Record<ComponentPlacement['region'], number> = {
  'left-edge': 35,
  'center-control': 35,
  'right-output': 35,
  'top-rail': 15,
  'bottom-ground': 150,
};
const regionOrder: ComponentPlacement['region'][] = [
  'top-rail',
  'left-edge',
  'center-control',
  'right-output',
  'bottom-ground',
];
const childSheetWidthMm = 40;

function buildPlacementPlan(
  intent: SchematicIntent,
  resolvedSymbolsByComponent: Map<string, SymbolCatalogRecord> = new Map(),
): PlacementPlan {
  const placements: ComponentPlacement[] = [];
  for (const sheet of intent.sheets.sort((left, right) => left.id.localeCompare(right.id))) {
    const components = intent.components
      .filter((component) => component.sheetId === sheet.id)
      .map((component) => ({ component, region: classifyRegion(component, intent) }))
      .sort(
        (left, right) =>
          regionOrder.indexOf(left.region) - regionOrder.indexOf(right.region) ||
          left.component.reference.localeCompare(right.component.reference) ||
          left.component.id.localeCompare(right.component.id),
      );
    const nextY = new Map<ComponentPlacement['region'], number>();
    for (const { component, region } of components) {
      const symbol = resolvedSymbolsByComponent.get(component.id);
      const pinPlacements = componentPinPlacements(component, symbol);
      const size = componentSize(component, symbol, pinPlacements);
      const yMm = nextY.get(region) ?? regionBaseY[region];
      nextY.set(region, yMm + Math.max(18, size.heightMm + 8));
      placements.push({
        componentId: component.id,
        reference: component.reference,
        sheetId: sheet.id,
        region,
        xMm: regionX[region],
        yMm,
        ...size,
        ...(symbol ? { symbolId: symbol.id, libraryId: symbol.libraryId } : {}),
        geometrySource: symbol ? 'catalog' : 'intent-generated',
        pinPlacements,
        reason: placementReason(region),
      });
    }
  }
  return { gridMm, componentPlacements: applyPlacementHints(intent, placements) };
}

function applyPlacementHints(
  intent: SchematicIntent,
  placements: ComponentPlacement[],
): ComponentPlacement[] {
  const byComponentId = new Map(placements.map((placement) => [placement.componentId, placement]));
  for (const hint of [...intent.layoutHints].sort((left, right) =>
    left.id.localeCompare(right.id),
  )) {
    const hintedPlacements = hint.objectIds.flatMap((objectId) => {
      const placement = byComponentId.get(objectId);
      return placement ? [placement] : [];
    });
    if (hintedPlacements.length === 0) continue;
    if (hint.kind === 'left-to-right-flow') {
      const startX = hint.xMm ?? hintedPlacements[0]!.xMm;
      const yMm = hint.yMm ?? hintedPlacements[0]!.yMm;
      let cursorX = startX;
      for (const placement of hintedPlacements) {
        byComponentId.set(placement.componentId, {
          ...placement,
          xMm: Number(cursorX.toFixed(2)),
          yMm,
          reason: `${placement.reason} Layout hint ${hint.id} keeps this flow left-to-right.`,
        });
        cursorX += placement.widthMm + 18;
      }
      continue;
    }
    if (hint.kind === 'relative-placement' && hintedPlacements.length > 1) {
      const anchor = hintedPlacements[0]!;
      for (const placement of hintedPlacements.slice(1)) {
        byComponentId.set(placement.componentId, {
          ...placement,
          xMm: Number((anchor.xMm + (hint.xMm ?? 0)).toFixed(2)),
          yMm: Number((anchor.yMm + (hint.yMm ?? 0)).toFixed(2)),
          reason: `${placement.reason} Layout hint ${hint.id} places it relative to ${anchor.reference}.`,
        });
      }
      continue;
    }
    if (hint.xMm !== undefined || hint.yMm !== undefined) {
      for (const placement of hintedPlacements)
        byComponentId.set(placement.componentId, {
          ...placement,
          xMm: hint.xMm ?? placement.xMm,
          yMm: hint.yMm ?? placement.yMm,
          reason: `${placement.reason} Layout hint ${hint.id} overrides the preview coordinate.`,
        });
    }
  }
  return placements.map((placement) => byComponentId.get(placement.componentId)!);
}

function buildWiringPlan(intent: SchematicIntent): WiringPlan {
  const netRoutes = intent.nets
    .map((net): NetRoute => {
      const connections = intent.connections.filter((connection) => connection.netId === net.id);
      const endpointCount = connections.reduce(
        (count, connection) => count + connection.endpoints.length,
        0,
      );
      const style = routeStyle(net.domain, endpointCount);
      return {
        netId: net.id,
        name: net.name,
        ...(net.sheetId ? { sheetId: net.sheetId } : {}),
        domain: net.domain,
        style,
        segmentCount: segmentCount(style, endpointCount),
        junctionCount: endpointCount > 2 ? endpointCount - 2 : 0,
        ...(style === 'local-label' || style === 'global-label' ? { label: net.name } : {}),
        reason: routeReason(style),
      };
    })
    .sort((left, right) => left.netId.localeCompare(right.netId));
  const noConnects = intent.components
    .flatMap((component) =>
      component.pins
        .filter((pin) => pin.noConnect)
        .map((pin) => ({
          componentId: component.id,
          pinNumber: pin.number,
          reason: 'Pin is intentionally marked no-connect in schematic intent.',
        })),
    )
    .sort(
      (left, right) =>
        left.componentId.localeCompare(right.componentId) ||
        left.pinNumber.localeCompare(right.pinNumber),
    );
  return { gridMm, netRoutes, noConnects };
}

function buildHierarchyPlan(intent: SchematicIntent): HierarchyPlan {
  const componentSheetIds = new Map(
    intent.components.map((component) => [component.id, component.sheetId]),
  );
  const rawPorts = new Map<string, Omit<SheetPort, 'side' | 'xMm' | 'yMm'>[]>();
  for (const sheet of intent.sheets.filter((candidate) => candidate.parentId)) {
    const descendantSheetIds = descendantSheetIdsFor(intent, sheet.id);
    const ports = intent.nets.flatMap((net) => {
      const endpointSheetIds = intent.connections
        .filter((connection) => connection.netId === net.id)
        .flatMap((connection) =>
          connection.endpoints.flatMap((endpoint) => {
            const sheetId = componentSheetIds.get(endpoint.componentId);
            return sheetId ? [sheetId] : [];
          }),
        );
      const hasInsideEndpoint = endpointSheetIds.some((sheetId) => descendantSheetIds.has(sheetId));
      const hasOutsideEndpoint = endpointSheetIds.some(
        (sheetId) => !descendantSheetIds.has(sheetId),
      );
      if (!hasInsideEndpoint || !hasOutsideEndpoint) return [];
      return [
        {
          sheetId: sheet.id,
          parentSheetId: sheet.parentId!,
          netId: net.id,
          name: net.name,
          direction: sheetPortDirection(net.domain),
          reason: `Net ${net.name} crosses the ${sheet.name} sheet boundary.`,
        },
      ];
    });
    rawPorts.set(
      sheet.id,
      ports.sort(
        (left, right) =>
          left.name.localeCompare(right.name) || left.netId.localeCompare(right.netId),
      ),
    );
  }

  const sheetPorts = [...rawPorts]
    .flatMap(([sheetId, ports]) => {
      const sheet = intent.sheets.find((candidate) => candidate.id === sheetId)!;
      const siblings = intent.sheets
        .filter((candidate) => candidate.parentId === sheet.parentId)
        .sort((left, right) => left.id.localeCompare(right.id));
      const box = childSheetBox(siblings.findIndex((candidate) => candidate.id === sheet.id));
      return ports.map((port, index): SheetPort => {
        const side = sheetPortSide(port.direction);
        return {
          ...port,
          side,
          xMm: side === 'left' ? box.x : box.x + childSheetWidthMm,
          yMm: Number((box.y + 5 + index * 5).toFixed(2)),
        };
      });
    })
    .sort(
      (left, right) =>
        left.parentSheetId.localeCompare(right.parentSheetId) ||
        left.sheetId.localeCompare(right.sheetId) ||
        left.name.localeCompare(right.name) ||
        left.netId.localeCompare(right.netId),
    );
  return { sheetPorts };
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

function childSheetBox(index: number): { x: number; y: number } {
  return { x: 30 + (index % 3) * 45, y: 120 + Math.floor(index / 3) * 30 };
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

function resolveDrawingSheet(intent: SchematicIntent): ResolvedDrawingSheet {
  const sheet = intent.drawingSheet ?? { paper: 'A4', fields: {} };
  const fields = {
    ...(sheet.sourceRevision ? { SourceRevision: sheet.sourceRevision } : {}),
    ...(sheet.engineer ? { Engineer: sheet.engineer } : {}),
    ...(sheet.project ? { Project: sheet.project } : {}),
    ...sheet.fields,
  };
  const resolved = {
    paper: sheet.paper,
    resolvedTitle: sheet.title ?? intent.title,
    ...(sheet.title ? { title: sheet.title } : {}),
    ...(sheet.revision ? { revision: sheet.revision } : {}),
    ...(sheet.date ? { date: sheet.date } : {}),
    ...(sheet.company ? { company: sheet.company } : {}),
    ...(sheet.engineer ? { engineer: sheet.engineer } : {}),
    ...(sheet.project ? { project: sheet.project } : {}),
    ...(sheet.sourceRevision ? { sourceRevision: sheet.sourceRevision } : {}),
    ...(sheet.template ? { template: sheet.template } : {}),
    fields,
    requiredFieldsPresent: Boolean(sheet.revision && sheet.date && sheet.engineer),
  };
  return resolved;
}

function classifyRegion(
  component: SchematicIntent['components'][number],
  intent: SchematicIntent,
): ComponentPlacement['region'] {
  const reference = component.reference.toUpperCase();
  const text = `${component.reference} ${component.value} ${component.fields['Role'] ?? ''} ${
    component.fields['Kind'] ?? ''
  }`.toLowerCase();
  const connectedDomains = new Set(
    component.pins
      .map((pin) => intent.nets.find((net) => net.id === pin.requiredNetId)?.domain)
      .filter(Boolean),
  );
  if (connectedDomains.size > 0 && [...connectedDomains].every((domain) => domain === 'ground'))
    return 'bottom-ground';
  if (connectedDomains.has('power') && reference.startsWith('#')) return 'top-rail';
  if (/connector|header|usb|input|jack/.test(text) || /^[JP]/.test(reference)) return 'left-edge';
  if (/mosfet|fet|switch|inductor|output|filter/.test(text) || /^[QL]/.test(reference))
    return 'right-output';
  if (
    /capacitor|resistor|diode|bootstrap|feedback|decoupling/.test(text) ||
    /^[RCD]/.test(reference)
  )
    return supportRegion(component, intent);
  return 'center-control';
}

function supportRegion(
  component: SchematicIntent['components'][number],
  intent: SchematicIntent,
): ComponentPlacement['region'] {
  const domains = component.pins
    .map((pin) => intent.nets.find((net) => net.id === pin.requiredNetId)?.domain)
    .filter(Boolean);
  if (domains.includes('ground')) return 'bottom-ground';
  if (domains.includes('power')) return 'top-rail';
  return 'center-control';
}

function componentSize(
  component: SchematicIntent['components'][number],
  symbol: SymbolCatalogRecord | undefined,
  pinPlacements: PinPlacement[],
): {
  widthMm: number;
  heightMm: number;
} {
  if (symbol?.bounds)
    return {
      widthMm: Math.max(12, Number((symbol.bounds.widthMm + 10).toFixed(2))),
      heightMm: Math.max(10, Number((symbol.bounds.heightMm + 8).toFixed(2))),
    };
  if (pinPlacements.length > 0) {
    const xs = pinPlacements.flatMap((pin) => [pin.xMm, pin.graphicEndXmm]);
    const ys = pinPlacements.flatMap((pin) => [pin.yMm, pin.graphicEndYmm]);
    return {
      widthMm: Math.max(12, Number((Math.max(...xs) - Math.min(...xs) + 10).toFixed(2))),
      heightMm: Math.max(10, Number((Math.max(...ys) - Math.min(...ys) + 8).toFixed(2))),
    };
  }
  const pinCount = component.pins.length;
  return {
    widthMm: Math.max(12, Math.min(36, 8 + Math.ceil(pinCount / 2) * 3)),
    heightMm: Math.max(10, Math.min(48, 8 + pinCount * 2)),
  };
}

function componentPinPlacements(
  component: SchematicIntent['components'][number],
  symbol?: SymbolCatalogRecord,
): PinPlacement[] {
  const intentPinsByNumber = new Map(component.pins.map((pin) => [pin.number, pin]));
  const catalogPins =
    symbol?.pins.map((pin): PinPlacement => {
      const geometry = pin.geometry;
      return {
        number: pin.number,
        name: pin.name,
        electricalType: pin.electricalType,
        hidden: pin.hidden,
        xMm: geometry?.connectionPoint.xMm ?? 0,
        yMm: geometry?.connectionPoint.yMm ?? 0,
        angleDeg: geometry?.angleDeg ?? 0,
        lengthMm: geometry?.lengthMm ?? 2.54,
        graphicEndXmm: geometry?.graphicEnd.xMm ?? 0,
        graphicEndYmm: geometry?.graphicEnd.yMm ?? 0,
        source: geometry ? 'catalog' : 'intent-generated',
      };
    }) ?? [];
  const catalogPinNumbers = new Set(catalogPins.map((pin) => pin.number));
  const missingIntentPins = [...intentPinsByNumber.values()]
    .filter((pin) => !catalogPinNumbers.has(pin.number))
    .sort((left, right) => left.number.localeCompare(right.number));
  if (missingIntentPins.length === 0 && catalogPins.length > 0)
    return catalogPins.sort((left, right) => left.number.localeCompare(right.number));
  const generatedPins = generatedPinPlacements(
    missingIntentPins.length ? missingIntentPins : component.pins,
  );
  const generatedByNumber = new Map(generatedPins.map((pin) => [pin.number, pin]));
  return [
    ...catalogPins,
    ...missingIntentPins.map((pin) => generatedByNumber.get(pin.number)!),
  ].sort((left, right) => left.number.localeCompare(right.number));
}

function generatedPinPlacements(
  pins: SchematicIntent['components'][number]['pins'],
): PinPlacement[] {
  const sorted = [...pins].sort((left, right) => left.number.localeCompare(right.number));
  const midpoint = (sorted.length - 1) / 2;
  return sorted.map((pin, index) => {
    const xMm = index % 2 === 0 ? -5 : 5;
    const yMm = Number(((index - midpoint) * 5).toFixed(2));
    const angleDeg = xMm <= 0 ? 0 : 180;
    const graphicEndXmm = Number((xMm + (xMm <= 0 ? 2.54 : -2.54)).toFixed(2));
    return {
      number: pin.number,
      name: pin.name ?? pin.number,
      electricalType: pin.electricalType ?? 'passive',
      hidden: false,
      xMm,
      yMm,
      angleDeg,
      lengthMm: 2.54,
      graphicEndXmm,
      graphicEndYmm: yMm,
      source: 'intent-generated',
    };
  });
}

function resolvedSymbolRecordsByComponent(
  catalog: SchematicKnowledgeCatalog | undefined,
  report: ReturnType<typeof resolveIntentSymbols> | undefined,
): Map<string, SymbolCatalogRecord> {
  if (!catalog || !report) return new Map();
  const byId = new Map(catalog.symbols.map((symbol) => [symbol.id, symbol]));
  return new Map(
    report.components.flatMap((component) => {
      if (!component.resolvedSymbolId) return [];
      const symbol = byId.get(component.resolvedSymbolId);
      return symbol ? [[component.componentId, symbol] as const] : [];
    }),
  );
}

function validateSymbolPinCoverage(
  intent: SchematicIntent,
  resolvedSymbolsByComponent: Map<string, SymbolCatalogRecord>,
): SchematicIntentFinding[] {
  const findings: SchematicIntentFinding[] = [];
  for (const component of intent.components) {
    const symbol = resolvedSymbolsByComponent.get(component.id);
    if (!symbol) continue;
    const symbolPinNumbers = new Set(symbol.pins.map((pin) => pin.number));
    const missingPinNumbers = component.pins
      .map((pin) => pin.number)
      .filter((pinNumber) => !symbolPinNumbers.has(pinNumber))
      .sort((left, right) => left.localeCompare(right));
    if (missingPinNumbers.length === 0) continue;
    add(
      findings,
      'SCH_SYMBOL_PIN_MISMATCH',
      'error',
      'component',
      component.id,
      `${component.reference} uses pin(s) ${missingPinNumbers.join(', ')} that do not exist on resolved symbol ${symbol.libraryId}.`,
      'Correct the intent pin numbers or resolve the component to the KiCad symbol variant that exposes those pins.',
    );
  }
  return findings;
}

function placementReason(region: ComponentPlacement['region']): string {
  if (region === 'left-edge') return 'Connectors and inputs stay on the left edge.';
  if (region === 'center-control') return 'Controller and logic devices stay central.';
  if (region === 'right-output') return 'Power stages, filters, and outputs flow to the right.';
  if (region === 'top-rail') return 'Power rail support elements stay above their owners.';
  return 'Ground references and returns are placed downward.';
}

function routeStyle(
  netDomain: SchematicIntent['nets'][number]['domain'],
  endpointCount: number,
): NetRoute['style'] {
  if (endpointCount === 0) return 'no-connect';
  if (netDomain === 'ground') return 'ground-symbol';
  if (netDomain === 'power') return 'power-symbol';
  if (endpointCount > 3) return 'global-label';
  if (endpointCount > 2) return 'local-label';
  return 'orthogonal-wire';
}

function segmentCount(style: NetRoute['style'], endpointCount: number): number {
  if (style === 'no-connect') return 0;
  if (style === 'power-symbol' || style === 'ground-symbol') return endpointCount;
  if (style === 'local-label' || style === 'global-label') return endpointCount;
  return Math.max(0, (endpointCount - 1) * 2);
}

function routeReason(style: NetRoute['style']): string {
  if (style === 'no-connect') return 'Net has no endpoints and should not emit wires.';
  if (style === 'power-symbol') return 'Power nets should use schematic power symbols.';
  if (style === 'ground-symbol') return 'Ground nets should use ground symbols.';
  if (style === 'global-label') return 'High fanout nets are clearer with global labels.';
  if (style === 'local-label') return 'Shared local nets are clearer with labels than long wires.';
  return `Two-endpoint net can use orthogonal wire segments on the schematic grid.`;
}

function validatePlacementPlan(
  plan: PlacementPlan,
  drawingSheet: ResolvedDrawingSheet,
): SchematicIntentFinding[] {
  const findings: SchematicIntentFinding[] = [];
  const bounds = usableSheetBounds(drawingSheet.paper);
  for (let leftIndex = 0; leftIndex < plan.componentPlacements.length; leftIndex += 1) {
    const left = plan.componentPlacements[leftIndex]!;
    if (outsideBounds(left, bounds))
      add(
        findings,
        'SCH_PLACE_COMPONENT_OUT_OF_FRAME',
        'error',
        'component',
        left.componentId,
        `${left.reference} extends outside the ${drawingSheet.paper} drawing frame.`,
        'Move the component with layout hints, choose a larger drawing sheet, or split the schematic across sheets.',
      );
    for (
      let rightIndex = leftIndex + 1;
      rightIndex < plan.componentPlacements.length;
      rightIndex += 1
    ) {
      const right = plan.componentPlacements[rightIndex]!;
      if (left.sheetId !== right.sheetId) continue;
      if (rectanglesOverlap(left, right))
        add(
          findings,
          'SCH_PLACE_COMPONENT_OVERLAP',
          'error',
          'component',
          left.componentId,
          `${left.reference} overlaps ${right.reference} in placement preview.`,
          'Add sheet-region or relative-placement hints, or split the schematic across sheets.',
        );
    }
  }
  return findings;
}

function usableSheetBounds(paper: string): {
  minXmm: number;
  minYmm: number;
  maxXmm: number;
  maxYmm: number;
} {
  const sheet = paperSizeMm(paper);
  const marginMm = 12;
  return {
    minXmm: marginMm,
    minYmm: marginMm,
    maxXmm: sheet.widthMm - marginMm,
    maxYmm: sheet.heightMm - marginMm,
  };
}

function paperSizeMm(paper: string): { widthMm: number; heightMm: number } {
  const normalized = paper.trim().toUpperCase();
  const sizes: Record<string, { widthMm: number; heightMm: number }> = {
    A4: { widthMm: 297, heightMm: 210 },
    A3: { widthMm: 420, heightMm: 297 },
    A2: { widthMm: 594, heightMm: 420 },
    A1: { widthMm: 841, heightMm: 594 },
    A0: { widthMm: 1189, heightMm: 841 },
    LETTER: { widthMm: 279.4, heightMm: 215.9 },
    LEGAL: { widthMm: 355.6, heightMm: 215.9 },
  };
  return sizes[normalized] ?? sizes['A4']!;
}

function outsideBounds(
  placement: ComponentPlacement,
  bounds: ReturnType<typeof usableSheetBounds>,
): boolean {
  return (
    placement.xMm < bounds.minXmm ||
    placement.yMm < bounds.minYmm ||
    placement.xMm + placement.widthMm > bounds.maxXmm ||
    placement.yMm + placement.heightMm > bounds.maxYmm
  );
}

function validateWiringPlan(intent: SchematicIntent, plan: WiringPlan): SchematicIntentFinding[] {
  const findings: SchematicIntentFinding[] = [];
  const connectionNetIds = new Set(intent.connections.map((connection) => connection.netId));
  for (const net of intent.nets)
    if (net.required && !connectionNetIds.has(net.id))
      add(
        findings,
        'SCH_ROUTE_REQUIRED_NET_UNCONNECTED',
        'error',
        'net',
        net.id,
        `Required net ${net.name} has no connection endpoints in wiring preview.`,
        'Connect at least one endpoint or mark the net as not required.',
      );
  for (const route of plan.netRoutes)
    if (route.style === 'orthogonal-wire' && route.segmentCount % 2 !== 0)
      add(
        findings,
        'SCH_ROUTE_NON_ORTHOGONAL_SEGMENT_PLAN',
        'error',
        'net',
        route.netId,
        `Net ${route.name} has an invalid orthogonal segment count.`,
        'Regenerate the wiring plan using horizontal/vertical segment pairs.',
      );
  return findings;
}

function validateProductionGeometry(
  plan: PlacementPlan,
  options: SchematicWriteOptions,
): SchematicIntentFinding[] {
  if (!options.production) return [];
  const findings: SchematicIntentFinding[] = [];
  for (const placement of plan.componentPlacements) {
    const generatedPins = placement.pinPlacements.filter((pin) => pin.source !== 'catalog');
    if (placement.geometrySource === 'catalog' && generatedPins.length === 0) continue;
    add(
      findings,
      'SCH_SYMBOL_GEOMETRY_REQUIRED',
      'error',
      'component',
      placement.componentId,
      `${placement.reference} does not have complete catalog-backed KiCad symbol geometry.`,
      'Ingest the exact KiCad symbol library and require all intent pins to resolve to catalog pins with geometry before production schematic generation.',
    );
  }
  return findings;
}

function rectanglesOverlap(left: ComponentPlacement, right: ComponentPlacement): boolean {
  const leftRight = left.xMm + left.widthMm;
  const rightRight = right.xMm + right.widthMm;
  const leftBottom = left.yMm + left.heightMm;
  const rightBottom = right.yMm + right.heightMm;
  return (
    left.xMm < rightRight &&
    leftRight > right.xMm &&
    left.yMm < rightBottom &&
    leftBottom > right.yMm
  );
}

function validateWriteStructure(intent: SchematicIntent): SchematicIntentFinding[] {
  const findings: SchematicIntentFinding[] = [];
  const roots = intent.sheets.filter((sheet) => !sheet.parentId);
  if (roots.length !== 1)
    add(
      findings,
      'SCH_WRITE_ROOT_SHEET_COUNT',
      'error',
      'intent',
      intent.id,
      `Schematic writer requires exactly one root sheet; found ${roots.length}.`,
      'Provide one sheet without parentId and make all other sheets descendants of it.',
    );
  const files = new Map<string, string>();
  for (const sheet of intent.sheets) {
    const existingSheetId = files.get(sheet.file);
    if (existingSheetId)
      add(
        findings,
        'SCH_WRITE_DUPLICATE_SHEET_FILE',
        'error',
        'sheet',
        sheet.id,
        `Sheet file ${sheet.file} is shared by ${existingSheetId} and ${sheet.id}.`,
        'Use one deterministic KiCad schematic file per sheet.',
      );
    files.set(sheet.file, sheet.id);
  }
  return findings;
}

function validateDrawingSheet(
  intent: SchematicIntent,
  drawingSheet: ResolvedDrawingSheet,
): SchematicIntentFinding[] {
  const findings: SchematicIntentFinding[] = [];
  const missing = [
    ...(drawingSheet.revision ? [] : ['revision']),
    ...(drawingSheet.date ? [] : ['date']),
    ...(drawingSheet.engineer ? [] : ['engineer']),
  ];
  if (missing.length > 0)
    add(
      findings,
      'SCH_DRAWING_SHEET_METADATA_INCOMPLETE',
      'warning',
      'intent',
      intent.id,
      `Drawing sheet metadata is missing: ${missing.join(', ')}.`,
      'Provide drawingSheet.revision, drawingSheet.date, and drawingSheet.engineer for release-grade exports.',
    );
  if (drawingSheet.template)
    add(
      findings,
      'SCH_DRAWING_SHEET_TEMPLATE_RECORDED',
      'info',
      'intent',
      intent.id,
      `Drawing sheet template ${drawingSheet.template} is recorded for downstream export.`,
      'Ensure the selected KiCad worksheet template is available in the export environment.',
    );
  return findings;
}

function rootSheet(intent: SchematicIntent): SchematicIntent['sheets'][number] {
  return intent.sheets.find((sheet) => !sheet.parentId) ?? intent.sheets[0]!;
}

function add(
  findings: SchematicIntentFinding[],
  code: SchematicIntentFinding['code'],
  severity: SchematicIntentFinding['severity'],
  objectType: string,
  objectId: string,
  message: string,
  remediation: string,
): void {
  findings.push({ code, severity, location: { objectType, objectId }, message, remediation });
}
