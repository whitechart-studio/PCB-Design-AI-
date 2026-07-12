import { ZodError } from 'zod';
import {
  fabricationProfileSchema,
  impedanceIntentSchema,
  mechanicalRequirementsSchema,
  mechanicalReportSchema,
  stackupReportSchema,
  type BoardReadModel,
  type MechanicalReport,
  type StackupReport,
} from '@pcb/contracts';
import type { BoardReaderPort } from '../ports/board-reader-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

export class BoardService {
  public constructor(
    private readonly reader: BoardReaderPort,
    private readonly documents: StructuredDocumentPort,
  ) {}
  public inspect(path: string): Promise<BoardReadModel> {
    return this.reader.read(path);
  }

  public async mechanical(path: string, requirementsPath?: string): Promise<MechanicalReport> {
    const board = await this.reader.read(path);
    const requirements = requirementsPath
      ? parse(
          mechanicalRequirementsSchema,
          await this.documents.load(requirementsPath),
          'mechanical requirements',
        )
      : undefined;
    const findings: MechanicalReport['findings'] = [];
    const edge = board.graphics.filter((graphic) => graphic.layer === 'Edge.Cuts');
    if (edge.some((graphic) => graphic.kind === 'arc'))
      findings.push({
        code: 'PCB_OUTLINE_ARC_UNSUPPORTED',
        severity: 'error',
        message:
          'Edge.Cuts arcs require explicit contour tessellation before dimensions are approved.',
        remediation:
          'Use supported closed primitives or add a reviewed arc-tessellation tolerance.',
      });
    const closed = edge.flatMap((graphic) => contour(graphic));
    const lineState = lineContours(edge.filter((graphic) => graphic.kind === 'line'));
    closed.push(...lineState.closed);
    if (lineState.open > 0)
      findings.push({
        code: 'PCB_OUTLINE_OPEN',
        severity: 'error',
        message: `${lineState.open} Edge.Cuts chain(s) are open.`,
        remediation: 'Close every outline chain within the coordinate tolerance.',
      });
    if (closed.length === 0)
      findings.push({
        code: 'PCB_OUTLINE_MISSING',
        severity: 'error',
        message: 'No closed Edge.Cuts contour was found.',
        remediation: 'Create one closed external board contour.',
      });
    const bounds = closed.length
      ? unionBounds(closed)
      : { minimumX: 0, minimumY: 0, maximumX: 0, maximumY: 0 };
    const largest = [...closed].sort((a, b) => b.area - a.area)[0];
    const cutouts = largest
      ? closed.filter((item) => item !== largest && inside(item.center, largest))
      : [];
    const islands = largest
      ? closed.filter((item) => item !== largest && !cutouts.includes(item))
      : [];
    const areaMm2 = Math.max(
      0,
      (largest?.area ?? 0) +
        islands.reduce((sum, item) => sum + item.area, 0) -
        cutouts.reduce((sum, item) => sum + item.area, 0),
    );
    const widthMm = bounds.maximumX - bounds.minimumX;
    const heightMm = bounds.maximumY - bounds.minimumY;
    for (const [code, actual, maximum, label] of [
      ['PCB_WIDTH_EXCEEDED', widthMm, requirements?.maximumWidthMm, 'width'],
      ['PCB_HEIGHT_EXCEEDED', heightMm, requirements?.maximumHeightMm, 'height'],
      ['PCB_THICKNESS_EXCEEDED', board.thicknessMm, requirements?.maximumThicknessMm, 'thickness'],
    ] as const)
      if (maximum !== undefined && actual > maximum)
        findings.push({
          code,
          severity: 'error',
          message: `Board ${label} ${actual.toFixed(3)} mm exceeds ${maximum.toFixed(3)} mm.`,
          remediation: `Reduce board ${label} or revise the approved enclosure requirement.`,
        });
    if (requirements?.minimumEdgeClearanceMm)
      for (const footprint of board.footprints) {
        const clearance = Math.min(
          footprint.position.x - bounds.minimumX,
          bounds.maximumX - footprint.position.x,
          footprint.position.y - bounds.minimumY,
          bounds.maximumY - footprint.position.y,
        );
        if (clearance < requirements.minimumEdgeClearanceMm)
          findings.push({
            code: 'PCB_EDGE_CLEARANCE',
            severity: 'warning',
            message: `${footprint.reference || footprint.id} origin is ${clearance.toFixed(3)} mm from the edge.`,
            remediation: 'Move the footprint or provide an approved edge-clearance exception.',
          });
      }
    return mechanicalReportSchema.parse({
      schemaVersion: '1.0',
      sourcePath: board.sourcePath,
      sourceHash: board.sourceHash,
      validOutline: !findings.some(
        (item) => item.code.startsWith('PCB_OUTLINE') && item.severity === 'error',
      ),
      widthMm,
      heightMm,
      areaMm2: Number(areaMm2.toFixed(6)),
      thicknessMm: board.thicknessMm,
      contourCount: closed.length,
      cutoutCount: cutouts.length,
      mountingHoles: board.footprints.flatMap((footprint) =>
        footprint.pads
          .filter((pad) => pad.type === 'np_thru_hole' && pad.drillMm)
          .map((pad) => ({
            footprintId: footprint.id,
            position: pad.position,
            drillMm: pad.drillMm!,
          })),
      ),
      keepouts: board.zones
        .filter((zone) => zone.keepout)
        .map((zone) => ({ id: zone.id, polygon: zone.polygon })),
      fixedMechanicalZones: board.graphics
        .filter((graphic) => ['Margin', 'Dwgs.User', 'User.Drawings'].includes(graphic.layer))
        .map((graphic) => ({ id: graphic.id, layer: graphic.layer, points: graphic.points })),
      findings,
    });
  }

  public async stackup(
    path: string,
    intentPath?: string,
    profilePath?: string,
  ): Promise<StackupReport> {
    const board = await this.reader.read(path);
    const findings: StackupReport['findings'] = [];
    const intents = intentPath
      ? parse(impedanceIntentSchema, await this.documents.load(intentPath), 'impedance intent')
          .constraints
      : [];
    const profile = profilePath
      ? parse(
          fabricationProfileSchema,
          await this.documents.load(profilePath),
          'fabrication profile',
        )
      : undefined;
    const calculatedThicknessMm = board.stackup.layers.reduce(
      (sum, layer) => sum + (layer.thicknessMm ?? 0),
      0,
    );
    const delta = Math.abs(calculatedThicknessMm - board.thicknessMm);
    const tolerance = profile?.thicknessToleranceMm ?? 0.01;
    if (delta > tolerance)
      findings.push({
        code: 'STACKUP_THICKNESS_MISMATCH',
        severity: 'error',
        message: `Stack-up totals ${calculatedThicknessMm.toFixed(4)} mm; board declares ${board.thicknessMm.toFixed(4)} mm.`,
        remediation: 'Reconcile dielectric, copper, and coating thicknesses.',
      });
    const copperLayers = board.layers.filter((layer) => layer.copper);
    for (const intent of intents) {
      if (!board.rules.netClasses.some((item) => item.name === intent.netClass))
        findings.push({
          code: 'IMPEDANCE_NETCLASS_MISSING',
          severity: 'error',
          message: `Impedance intent references missing net class ${intent.netClass}.`,
          remediation: 'Create and assign the named net class before release.',
        });
      for (const layer of intent.layers)
        if (!copperLayers.some((item) => item.name === layer))
          findings.push({
            code: 'IMPEDANCE_LAYER_INVALID',
            severity: 'error',
            message: `${intent.netClass} references unavailable copper layer ${layer}.`,
            remediation: 'Map the constraint to an existing signal copper layer.',
          });
    }
    if (profile) {
      const materials = board.stackup.layers.flatMap((layer) => layer.material ?? []);
      if (!profile.supportedLayerCounts.includes(copperLayers.length))
        findings.push({
          code: 'FAB_LAYER_COUNT_UNSUPPORTED',
          severity: 'error',
          message: `${profile.name} does not support ${copperLayers.length} copper layers.`,
          remediation: 'Select a supported stack-up or fabricator profile.',
        });
      if (
        board.thicknessMm < profile.minimumThicknessMm ||
        board.thicknessMm > profile.maximumThicknessMm
      )
        findings.push({
          code: 'FAB_THICKNESS_UNSUPPORTED',
          severity: 'error',
          message: `${board.thicknessMm} mm is outside ${profile.name} thickness capability.`,
          remediation: 'Select a supported finished thickness.',
        });
      for (const material of new Set(materials))
        if (!profile.supportedMaterials.includes(material))
          findings.push({
            code: 'FAB_MATERIAL_UNSUPPORTED',
            severity: 'error',
            message: `${profile.name} does not support ${material}.`,
            remediation: 'Use an approved laminate or fabricator.',
          });
      if (board.stackup.finish && !profile.supportedFinishes.includes(board.stackup.finish))
        findings.push({
          code: 'FAB_FINISH_UNSUPPORTED',
          severity: 'error',
          message: `${profile.name} does not support ${board.stackup.finish}.`,
          remediation: 'Choose a supported copper finish.',
        });
    }
    return stackupReportSchema.parse({
      schemaVersion: '1.0',
      sourcePath: board.sourcePath,
      sourceHash: board.sourceHash,
      copperLayerCount: copperLayers.length,
      declaredThicknessMm: board.thicknessMm,
      calculatedThicknessMm: Number(calculatedThicknessMm.toFixed(6)),
      thicknessDeltaMm: Number(delta.toFixed(6)),
      valid: !findings.some((item) => item.severity === 'error'),
      finish: board.stackup.finish,
      impedanceIntents: intents,
      findings,
    });
  }
}

type Contour = {
  points: Array<{ x: number; y: number }>;
  area: number;
  center: { x: number; y: number };
  radius?: number;
};
function contour(graphic: BoardReadModel['graphics'][number]): Contour[] {
  if (graphic.kind === 'rect' && graphic.points.length >= 2) {
    const [a, b] = graphic.points;
    const points = [
      { x: a!.x, y: a!.y },
      { x: b!.x, y: a!.y },
      { x: b!.x, y: b!.y },
      { x: a!.x, y: b!.y },
    ];
    return [shape(points)];
  }
  if (graphic.kind === 'circle' && graphic.points.length >= 2) {
    const center = graphic.points[0]!;
    const edge = graphic.points[1]!;
    const radius = Math.hypot(edge.x - center.x, edge.y - center.y);
    return [
      {
        points: [
          { x: center.x - radius, y: center.y - radius },
          { x: center.x + radius, y: center.y + radius },
        ],
        area: Math.PI * radius * radius,
        center,
        radius,
      },
    ];
  }
  if (graphic.kind === 'polygon' && graphic.points.length >= 3) return [shape(graphic.points)];
  return [];
}
function lineContours(lines: BoardReadModel['graphics']): { closed: Contour[]; open: number } {
  const remaining = lines.map((line) => line.points.slice(0, 2));
  const closed: Contour[] = [];
  let open = 0;
  while (remaining.length) {
    const chain = remaining.shift()!;
    let changed = true;
    while (changed) {
      changed = false;
      const end = chain.at(-1)!;
      const index = remaining.findIndex(
        (candidate) => equal(end, candidate[0]!) || equal(end, candidate[1]!),
      );
      if (index >= 0) {
        const next = remaining.splice(index, 1)[0]!;
        chain.push(equal(end, next[0]!) ? next[1]! : next[0]!);
        changed = true;
      }
    }
    if (chain.length >= 4 && equal(chain[0]!, chain.at(-1)!))
      closed.push(shape(chain.slice(0, -1)));
    else open++;
  }
  return { closed, open };
}
function shape(points: Array<{ x: number; y: number }>): Contour {
  const signed =
    points.reduce((sum, point, index) => {
      const next = points[(index + 1) % points.length]!;
      return sum + point.x * next.y - next.x * point.y;
    }, 0) / 2;
  return {
    points,
    area: Math.abs(signed),
    center: {
      x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
      y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
    },
  };
}
function unionBounds(contours: Contour[]) {
  const points = contours.flatMap((item) =>
    item.radius
      ? [
          { x: item.center.x - item.radius, y: item.center.y - item.radius },
          { x: item.center.x + item.radius, y: item.center.y + item.radius },
        ]
      : item.points,
  );
  return {
    minimumX: Math.min(...points.map((p) => p.x)),
    minimumY: Math.min(...points.map((p) => p.y)),
    maximumX: Math.max(...points.map((p) => p.x)),
    maximumY: Math.max(...points.map((p) => p.y)),
  };
}
function inside(point: { x: number; y: number }, contour: Contour) {
  if (contour.radius)
    return Math.hypot(point.x - contour.center.x, point.y - contour.center.y) < contour.radius;
  let insideValue = false;
  for (let i = 0, j = contour.points.length - 1; i < contour.points.length; j = i++) {
    const a = contour.points[i]!,
      b = contour.points[j]!;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    )
      insideValue = !insideValue;
  }
  return insideValue;
}
function equal(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.abs(a.x - b.x) <= 1e-6 && Math.abs(a.y - b.y) <= 1e-6;
}
function parse<T>(schema: { parse(value: unknown): T }, value: unknown, label: string): T {
  try {
    return schema.parse(value);
  } catch (error) {
    if (error instanceof ZodError)
      throw new PcbError(
        'INVALID_REQUEST',
        `Invalid ${label}: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
      );
    throw error;
  }
}
