import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  manufacturingDrcProfileSchema,
  manufacturingDrcReportSchema,
  type BoardReadModel,
  type ManufacturingDrcProfile,
  type ManufacturingDrcReport,
} from '@pcb/contracts';
import type { BoardReaderPort } from '../ports/board-reader-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

type Finding = ManufacturingDrcReport['findings'][number];

export class ManufacturingDrcService {
  public constructor(
    private readonly boards: BoardReaderPort,
    private readonly documents: StructuredDocumentPort,
  ) {}

  public async run(boardPath: string, profilePath: string): Promise<ManufacturingDrcReport> {
    const [board, profile] = await Promise.all([
      this.boards.read(boardPath),
      this.load(profilePath),
    ]);
    const findings: Finding[] = [];
    const add = (
      code: string,
      severity: Finding['severity'],
      category: Finding['category'],
      scope: string,
      message: string,
      remediation: string,
      measured?: Finding['measured'],
      limit?: Finding['limit'],
    ) =>
      findings.push({
        id: `drc:${createHash('sha256').update(`${code}|${scope}`).digest('hex').slice(0, 20)}`,
        code,
        severity,
        category,
        scope,
        message,
        remediation,
        ...(measured ? { measured } : {}),
        ...(limit ? { limit } : {}),
      });

    for (const track of board.tracks)
      if (track.widthMm < profile.limits.minimumTrackWidthMm)
        add(
          'DRC_TRACK_WIDTH',
          'error',
          'fabrication',
          `track:${track.id}`,
          `Track width ${track.widthMm} mm is below the profile minimum.`,
          'Increase track width or use an approved fabrication profile.',
          mm(track.widthMm),
          mm(profile.limits.minimumTrackWidthMm),
        );

    for (const via of board.vias) {
      checkDrill(via.drillMm, `via:${via.id}`, profile, add);
      const ring = (via.sizeMm - via.drillMm) / 2;
      if (ring < profile.limits.minimumAnnularRingMm)
        add(
          'DRC_ANNULAR_RING',
          'error',
          'fabrication',
          `via:${via.id}`,
          `Via annular ring ${format(ring)} mm is below the profile minimum.`,
          'Increase via diameter or reduce the drill within approved limits.',
          mm(ring),
          mm(profile.limits.minimumAnnularRingMm),
        );
    }
    for (const footprint of board.footprints)
      for (const pad of footprint.pads) {
        if (pad.drillMm !== undefined)
          checkDrill(pad.drillMm, `pad:${footprint.reference}.${pad.number}`, profile, add);
        if (pad.drillMm !== undefined && pad.size && pad.type !== 'np_thru_hole') {
          const ring = (Math.min(pad.size.x, pad.size.y) - pad.drillMm) / 2;
          if (ring < profile.limits.minimumAnnularRingMm)
            add(
              'DRC_ANNULAR_RING',
              'error',
              'fabrication',
              `pad:${footprint.reference}.${pad.number}`,
              `Pad annular ring ${format(ring)} mm is below the profile minimum.`,
              'Increase pad copper diameter or reduce drill size.',
              mm(ring),
              mm(profile.limits.minimumAnnularRingMm),
            );
        }
      }

    const bounds = boardBounds(board);
    if (!bounds)
      add(
        'DRC_OUTLINE_UNAVAILABLE',
        'error',
        'mechanical',
        'board',
        'A closed rectangular board extent could not be derived.',
        'Correct Edge.Cuts before fabrication review.',
      );
    else {
      for (const item of edgeItems(board)) {
        const clearance =
          Math.min(
            item.x - bounds.minX,
            bounds.maxX - item.x,
            item.y - bounds.minY,
            bounds.maxY - item.y,
          ) - item.radius;
        if (clearance < profile.limits.minimumEdgeClearanceMm)
          add(
            'DRC_EDGE_CLEARANCE',
            'error',
            'mechanical',
            item.scope,
            `${item.scope} edge clearance ${format(clearance)} mm is below the profile minimum.`,
            'Move copper or drilled features away from the board edge.',
            mm(clearance),
            mm(profile.limits.minimumEdgeClearanceMm),
          );
      }
    }

    if (profile.requireTestAccess) {
      const testNets = new Set(
        board.footprints
          .filter((item) => /^TP/i.test(item.reference))
          .flatMap((item) =>
            item.pads.flatMap((pad) => (pad.netId === undefined ? [] : [pad.netId])),
          ),
      );
      for (const net of board.nets.filter((item) => item.id !== 0))
        if (!testNets.has(net.id))
          add(
            'DRC_TEST_ACCESS',
            'warning',
            'assembly',
            `net:${net.name}`,
            `Net ${net.name} has no normalized test-point footprint.`,
            'Add an accessible test point or record a scoped waiver.',
            count(0),
            count(1),
          );
      for (const footprint of board.footprints.filter((item) => /^TP/i.test(item.reference)))
        for (const pad of footprint.pads)
          if (
            pad.size &&
            Math.min(pad.size.x, pad.size.y) < profile.limits.minimumTestPointDiameterMm
          )
            add(
              'DRC_TEST_POINT_SIZE',
              'warning',
              'assembly',
              `pad:${footprint.reference}.${pad.number}`,
              'Test point diameter is below the assembly profile.',
              'Increase accessible copper diameter.',
              mm(Math.min(pad.size.x, pad.size.y)),
              mm(profile.limits.minimumTestPointDiameterMm),
            );
    }

    const copper = new Map<string, number>();
    for (const track of board.tracks)
      copper.set(
        track.layer,
        (copper.get(track.layer) ?? 0) +
          Math.hypot(track.end.x - track.start.x, track.end.y - track.start.y) * track.widthMm,
      );
    const values = [...copper.values()];
    if (values.length > 1) {
      const maximum = Math.max(...values);
      const minimum = Math.min(...values);
      const imbalance = maximum === 0 ? 0 : ((maximum - minimum) / maximum) * 100;
      if (imbalance > profile.limits.maximumCopperImbalancePercent)
        add(
          'DRC_COPPER_IMBALANCE',
          'warning',
          'fabrication',
          'board:copper',
          `Routed copper proxy imbalance is ${format(imbalance)}%.`,
          'Review copper distribution and add balancing copper where fabrication requires it.',
          percent(imbalance),
          percent(profile.limits.maximumCopperImbalancePercent),
        );
    }

    for (const evidence of [
      [
        'DRC_MASK_EVIDENCE_UNAVAILABLE',
        'Solder-mask sliver geometry is not represented in the normalized board model.',
      ],
      [
        'DRC_PASTE_EVIDENCE_UNAVAILABLE',
        'Paste aperture geometry is not represented in the normalized board model.',
      ],
      [
        'DRC_SILK_EVIDENCE_UNAVAILABLE',
        'Footprint silkscreen geometry is not represented in the normalized board model.',
      ],
      [
        'DRC_COURTYARD_EVIDENCE_UNAVAILABLE',
        'Footprint courtyard geometry is not represented in the normalized board model.',
      ],
    ] as const)
      add(
        evidence[0],
        'warning',
        'assembly',
        'board',
        evidence[1],
        'Run native KiCad DRC and retain its report as complementary release evidence.',
      );

    const today = new Date().toISOString().slice(0, 10);
    const resolved = findings
      .map((finding) => {
        const waiver = profile.waivers.find(
          (item) =>
            item.code === finding.code &&
            (item.scope === '*' || item.scope === finding.scope) &&
            (!item.expiresOn || item.expiresOn >= today),
        );
        return waiver
          ? {
              ...finding,
              waiver: {
                id: waiver.id,
                justification: waiver.justification,
                approvedBy: waiver.approvedBy,
                ...(waiver.expiresOn ? { expiresOn: waiver.expiresOn } : {}),
              },
            }
          : finding;
      })
      .sort(
        (a, b) =>
          a.category.localeCompare(b.category) ||
          a.code.localeCompare(b.code) ||
          a.scope.localeCompare(b.scope),
      );
    const active = resolved.filter((finding) => !finding.waiver);
    const failed =
      profile.failOn === 'never'
        ? false
        : active.some((finding) => finding.severity === 'error' || profile.failOn === 'warning');
    return manufacturingDrcReportSchema.parse({
      schemaVersion: '1.0',
      sourcePath: board.sourcePath,
      sourceHash: board.sourceHash,
      profile: profile.name,
      passed: !failed,
      assumptions: [
        'Dimensions are millimetres.',
        'Edge clearance uses the outer axis-aligned extent derived from Edge.Cuts.',
        'Copper balance uses routed track area as a deterministic proxy.',
        'Native KiCad DRC remains required for mask, paste, silkscreen, and courtyard geometry.',
      ],
      counts: {
        total: resolved.length,
        error: active.filter((item) => item.severity === 'error').length,
        warning: active.filter((item) => item.severity === 'warning').length,
        waived: resolved.filter((item) => item.waiver).length,
      },
      findings: resolved,
    });
  }

  private async load(path: string): Promise<ManufacturingDrcProfile> {
    try {
      return manufacturingDrcProfileSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Manufacturing DRC profile is invalid: ${error.issues.map((item) => `${item.path.join('.')}: ${item.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

type Add = (
  code: string,
  severity: Finding['severity'],
  category: Finding['category'],
  scope: string,
  message: string,
  remediation: string,
  measured?: Finding['measured'],
  limit?: Finding['limit'],
) => void;
function checkDrill(
  value: number,
  scope: string,
  profile: ManufacturingDrcProfile,
  add: Add,
): void {
  if (value < profile.limits.minimumDrillMm)
    add(
      'DRC_DRILL_TOO_SMALL',
      'error',
      'fabrication',
      scope,
      `Drill ${value} mm is below the profile minimum.`,
      'Increase drill diameter.',
      mm(value),
      mm(profile.limits.minimumDrillMm),
    );
  if (value > profile.limits.maximumDrillMm)
    add(
      'DRC_DRILL_TOO_LARGE',
      'error',
      'fabrication',
      scope,
      `Drill ${value} mm exceeds the profile maximum.`,
      'Use an approved drill size or update the profile.',
      mm(value),
      mm(profile.limits.maximumDrillMm),
    );
}
function boardBounds(board: BoardReadModel) {
  const points = board.graphics
    .filter((item) => item.layer === 'Edge.Cuts')
    .flatMap((item) => item.points);
  if (points.length < 2) return null;
  return {
    minX: Math.min(...points.map((p) => p.x)),
    maxX: Math.max(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxY: Math.max(...points.map((p) => p.y)),
  };
}
function edgeItems(board: BoardReadModel) {
  return [
    ...board.vias.map((item) => ({
      scope: `via:${item.id}`,
      x: item.position.x,
      y: item.position.y,
      radius: item.sizeMm / 2,
    })),
    ...board.footprints.flatMap((footprint) =>
      footprint.pads.map((pad) => ({
        scope: `pad:${footprint.reference}.${pad.number}`,
        x: pad.position.x,
        y: pad.position.y,
        radius: pad.size ? Math.max(pad.size.x, pad.size.y) / 2 : 0,
      })),
    ),
    ...board.tracks.flatMap((item) => [
      {
        scope: `track:${item.id}:start`,
        x: item.start.x,
        y: item.start.y,
        radius: item.widthMm / 2,
      },
      { scope: `track:${item.id}:end`, x: item.end.x, y: item.end.y, radius: item.widthMm / 2 },
    ]),
  ];
}
function mm(value: number) {
  return { value, unit: 'mm' as const };
}
function percent(value: number) {
  return { value, unit: 'percent' as const };
}
function count(value: number) {
  return { value, unit: 'count' as const };
}
function format(value: number) {
  return Number(value.toPrecision(6)).toString();
}
