import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  boardAnalysisProfileSchema,
  boardAnalysisReportSchema,
  type BoardAnalysisProfile,
  type BoardAnalysisReport,
  type BoardReadModel,
} from '@pcb/contracts';
import type { BoardReaderPort } from '../ports/board-reader-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

type Finding = BoardAnalysisReport['findings'][number];
type Track = BoardReadModel['tracks'][number];

export class BoardAnalysisService {
  public constructor(
    private readonly boards: BoardReaderPort,
    private readonly documents: StructuredDocumentPort,
  ) {}

  public async analyze(boardPath: string, profilePath: string): Promise<BoardAnalysisReport> {
    const [board, profile] = await Promise.all([
      this.boards.read(boardPath),
      this.load(profilePath),
    ]);
    const findings: Finding[] = [];
    const boardNets = new Map(board.nets.map((net) => [net.name, net.id]));
    const profileNets = new Map(profile.nets.map((net) => [net.net, net]));
    const add = (finding: Omit<Finding, 'id'>) =>
      findings.push({
        id: `analysis:${createHash('sha256')
          .update(`${finding.code}|${finding.net ?? 'board'}|${finding.geometryIds.join(',')}`)
          .digest('hex')
          .slice(0, 20)}`,
        ...finding,
      });

    for (const configured of profile.nets)
      if (!boardNets.has(configured.net))
        add({
          code: 'ANALYSIS_NET_NOT_FOUND',
          severity: 'error',
          category: 'routing',
          net: configured.net,
          geometryIds: [],
          message: `Profile net ${configured.net} does not exist on the board.`,
          rationale: 'Analysis intent must resolve to source connectivity.',
          confidence: 'high',
          method: 'geometric',
          remediation: 'Correct the profile or board net name.',
        });

    const nets = board.nets
      .filter((net) => net.id !== 0)
      .map((net) => {
        const configured = profileNets.get(net.name);
        const tracks = board.tracks.filter((track) => track.netId === net.id);
        const vias = board.vias.filter((via) => via.netId === net.id);
        const pads = board.footprints.flatMap((footprint) =>
          footprint.pads
            .filter((pad) => pad.netId === net.id)
            .map((pad) => ({ ...pad, footprint: footprint.reference })),
        );
        const lengths = tracks.map(length);
        const widths = tracks.map((track) => track.widthMm);
        const layers = [
          ...new Set([...tracks.map((track) => track.layer), ...vias.flatMap((via) => via.layers)]),
        ].sort();
        const geometryIds = [
          ...tracks.map((track) => track.id),
          ...vias.map((via) => via.id),
        ].sort();
        const trackLengthMm = sum(lengths);
        const minimumWidthMm = widths.length ? Math.min(...widths) : 0;
        const maximumWidthMm = widths.length ? Math.max(...widths) : 0;
        const role = configured?.role ?? 'general';

        if (pads.length > 1 && tracks.length === 0 && vias.length === 0)
          add({
            code: 'ROUTING_UNROUTED_NET',
            severity: 'error',
            category: 'routing',
            net: net.name,
            geometryIds: pads.map((pad) => pad.id).sort(),
            message: `${net.name} has ${pads.length} pads but no normalized routed copper.`,
            rationale:
              'A multi-pad net requires conductive board geometry or a documented plane connection.',
            confidence: 'medium',
            method: 'engineering-estimate',
            measured: quantity(0, 'track-count'),
            limit: quantity(1, 'track-count'),
            remediation: 'Route the net or verify its zone connectivity in native KiCad DRC.',
          });

        if (minimumWidthMm > 0 && maximumWidthMm > 0) {
          const ratio = minimumWidthMm / maximumWidthMm;
          if (ratio < profile.limits.minimumNeckdownRatio)
            add({
              code: 'ROUTING_NECKDOWN',
              severity: role === 'power' ? 'error' : 'warning',
              category: 'routing',
              net: net.name,
              geometryIds: tracks
                .filter((track) => track.widthMm === minimumWidthMm)
                .map((track) => track.id),
              message: `${net.name} necks down to ${format(minimumWidthMm)} mm.`,
              rationale: 'Abrupt narrow sections increase resistance and current density.',
              confidence: 'high',
              method: 'geometric',
              measured: quantity(ratio, 'ratio'),
              limit: quantity(profile.limits.minimumNeckdownRatio, 'ratio'),
              remediation: 'Widen the cited segments or document the pad-escape constraint.',
            });
        }

        const maximumViaCount = configured?.maximumViaCount ?? profile.limits.maximumViaCount;
        if (vias.length > maximumViaCount)
          add({
            code: 'ROUTING_VIA_COUNT',
            severity: role === 'clock' || role === 'high-speed' ? 'error' : 'warning',
            category: 'routing',
            net: net.name,
            geometryIds: vias.map((via) => via.id).sort(),
            message: `${net.name} uses ${vias.length} vias.`,
            rationale: 'Each layer transition adds discontinuity and return-path risk.',
            confidence: 'high',
            method: 'geometric',
            measured: quantity(vias.length, 'count'),
            limit: quantity(maximumViaCount, 'count'),
            remediation: 'Reduce layer transitions or approve the topology with SI evidence.',
          });

        if (configured?.maximumLengthMm !== undefined && trackLengthMm > configured.maximumLengthMm)
          add({
            code: 'ROUTING_LENGTH',
            severity: 'error',
            category: 'routing',
            net: net.name,
            geometryIds,
            message: `${net.name} routed length is ${format(trackLengthMm)} mm.`,
            rationale: 'The governed maximum captures timing, loss, or topology intent.',
            confidence: 'high',
            method: 'geometric',
            measured: quantity(trackLengthMm, 'mm'),
            limit: quantity(configured.maximumLengthMm, 'mm'),
            remediation: 'Shorten the route or update the approved constraint with evidence.',
          });

        checkReturnPath(
          board,
          net.id,
          net.name,
          role,
          configured?.referenceNets ?? [],
          tracks,
          add,
        );
        checkEdgeAndLoop(board, net.name, role, tracks, profile, add);

        let estimatedCurrentCapacityA: number | undefined;
        let estimatedTemperatureRiseC: number | undefined;
        if (minimumWidthMm > 0 && configured?.expectedCurrentA !== undefined) {
          const copperWeight = minimumCopperWeight(board, layers);
          estimatedCurrentCapacityA = currentCapacity(
            minimumWidthMm,
            copperWeight,
            profile.limits.maximumEstimatedTemperatureRiseC,
            layers,
          );
          estimatedTemperatureRiseC = temperatureRise(
            configured.expectedCurrentA,
            minimumWidthMm,
            copperWeight,
            layers,
          );
          if (configured.expectedCurrentA > estimatedCurrentCapacityA)
            add({
              code: 'POWER_CURRENT_CAPACITY_ESTIMATE',
              severity: 'error',
              category: 'power',
              net: net.name,
              geometryIds: tracks
                .filter((track) => track.widthMm === minimumWidthMm)
                .map((track) => track.id),
              message: `${net.name} expected current exceeds its conservative track-capacity estimate.`,
              rationale:
                'IPC-2221-style external/internal trace equations are screening estimates, not a thermal solver.',
              confidence: copperWeight === 1 ? 'low' : 'medium',
              method: 'engineering-estimate',
              measured: quantity(configured.expectedCurrentA, 'A'),
              limit: quantity(estimatedCurrentCapacityA, 'A'),
              remediation:
                'Increase copper cross-section and validate temperature rise with fabrication stack-up data.',
            });
          if (estimatedTemperatureRiseC > profile.limits.maximumEstimatedTemperatureRiseC)
            add({
              code: 'THERMAL_TEMPERATURE_RISE_ESTIMATE',
              severity: 'error',
              category: 'thermal',
              net: net.name,
              geometryIds: tracks
                .filter((track) => track.widthMm === minimumWidthMm)
                .map((track) => track.id),
              message: `${net.name} estimated track temperature rise is ${format(estimatedTemperatureRiseC)} °C.`,
              rationale:
                'The narrowest copper section controls the conservative IPC-2221-style screening estimate.',
              confidence: copperWeight === 1 ? 'low' : 'medium',
              method: 'engineering-estimate',
              measured: quantity(estimatedTemperatureRiseC, 'degC'),
              limit: quantity(profile.limits.maximumEstimatedTemperatureRiseC, 'degC'),
              remediation:
                'Increase copper cross-section, improve cooling, and validate with a thermal solver or measurement.',
            });
        }

        return {
          net: net.name,
          role,
          trackLengthMm,
          minimumWidthMm,
          maximumWidthMm,
          viaCount: vias.length,
          padCount: pads.length,
          layers,
          ...(estimatedCurrentCapacityA === undefined ? {} : { estimatedCurrentCapacityA }),
          ...(estimatedTemperatureRiseC === undefined ? {} : { estimatedTemperatureRiseC }),
        };
      })
      .sort((left, right) => left.net.localeCompare(right.net));

    checkVoltageSpacing(board, profile, boardNets, add);
    checkSensitiveSeparation(board, profile, boardNets, add);
    if (board.zones.length)
      add({
        code: 'PLANE_FILL_TOPOLOGY_EVIDENCE_GAP',
        severity: 'info',
        category: 'return-path',
        geometryIds: board.zones.map((zone) => zone.id).sort(),
        message:
          'Normalized zone outlines cannot prove filled copper islands or stitching continuity.',
        rationale: 'Island removal and plane continuity depend on the native filled-zone result.',
        confidence: 'high',
        method: 'evidence-gap',
        remediation: 'Retain native KiCad zone-fill, DRC, and visual plane-review evidence.',
      });
    const sorted = findings.sort(
      (a, b) =>
        a.category.localeCompare(b.category) ||
        (a.net ?? '').localeCompare(b.net ?? '') ||
        a.code.localeCompare(b.code),
    );
    return boardAnalysisReportSchema.parse({
      schemaVersion: '1.0',
      sourcePath: board.sourcePath,
      sourceHash: board.sourceHash,
      profile: profile.name,
      readOnly: true,
      assumptions: [
        'All board dimensions are millimetres.',
        'Current and temperature results are IPC-2221-style screening estimates, not field or thermal simulation.',
        'Return-path continuity is inferred from normalized zones and layer usage; native zone-fill evidence remains required.',
        'Loop area is a route bounding-box proxy and voltage spacing uses straight-segment geometry.',
        ...profile.assumptions,
      ],
      nets,
      findings: sorted,
      passed: !sorted.some((finding) => finding.severity === 'error'),
    });
  }

  private async load(path: string): Promise<BoardAnalysisProfile> {
    try {
      return boardAnalysisProfileSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Board analysis profile is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

type Add = (finding: Omit<Finding, 'id'>) => void;
function checkReturnPath(
  board: BoardReadModel,
  netId: number,
  net: string,
  role: BoardAnalysisProfile['nets'][number]['role'],
  references: string[],
  tracks: Track[],
  add: Add,
): void {
  if (!['clock', 'high-speed', 'sensitive'].includes(role)) return;
  if (!references.length) {
    add({
      code: 'RETURN_PATH_INTENT_MISSING',
      severity: 'warning',
      category: 'return-path',
      net,
      geometryIds: tracks.map((track) => track.id),
      message: `${net} has no governed reference-net intent.`,
      rationale: 'Return-path conclusions require an explicit reference conductor.',
      confidence: 'high',
      method: 'evidence-gap',
      remediation: 'Declare approved reference nets in the analysis profile.',
    });
    return;
  }
  const referenceIds = new Set(
    board.nets.filter((item) => references.includes(item.name)).map((item) => item.id),
  );
  const zones = board.zones.filter((zone) => referenceIds.has(zone.netId) && !zone.keepout);
  if (!zones.length)
    add({
      code: 'RETURN_PATH_ZONE_EVIDENCE',
      severity: 'warning',
      category: 'return-path',
      net,
      geometryIds: tracks.map((track) => track.id),
      message: `${net} lacks normalized zone evidence for ${references.join(', ')}.`,
      rationale: 'A continuous nearby reference reduces loop inductance and emissions.',
      confidence: 'low',
      method: 'evidence-gap',
      remediation:
        'Inspect filled zones and reference transitions in KiCad; add stitching vias where required.',
    });
  void netId;
}

function checkEdgeAndLoop(
  board: BoardReadModel,
  net: string,
  role: BoardAnalysisProfile['nets'][number]['role'],
  tracks: Track[],
  profile: BoardAnalysisProfile,
  add: Add,
): void {
  if (!['clock', 'high-speed', 'sensitive'].includes(role) || !tracks.length) return;
  const bounds = boardBounds(board);
  if (bounds) {
    const edge = Math.min(
      ...tracks
        .flatMap((track) => [track.start, track.end])
        .map((point) =>
          Math.min(
            point.x - bounds.minX,
            bounds.maxX - point.x,
            point.y - bounds.minY,
            bounds.maxY - point.y,
          ),
        ),
    );
    if (edge < profile.limits.minimumEdgeDistanceMm)
      add({
        code: 'EMC_EDGE_COUPLING',
        severity: 'warning',
        category: 'emc',
        net,
        geometryIds: tracks.map((track) => track.id),
        message: `${net} approaches the board edge within ${format(edge)} mm.`,
        rationale:
          'Fast or sensitive routing near an edge can increase radiation or susceptibility.',
        confidence: 'medium',
        method: 'geometric',
        measured: quantity(edge, 'mm'),
        limit: quantity(profile.limits.minimumEdgeDistanceMm, 'mm'),
        remediation: 'Move the route inward or document enclosure/reference-plane mitigation.',
      });
  }
  const points = tracks.flatMap((track) => [track.start, track.end]);
  const area =
    (Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x))) *
    (Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y)));
  if (area > profile.limits.maximumLoopProxyMm2)
    add({
      code: 'EMC_LOOP_AREA_PROXY',
      severity: 'warning',
      category: 'emc',
      net,
      geometryIds: tracks.map((track) => track.id),
      message: `${net} route bounding-box proxy is ${format(area)} mm².`,
      rationale:
        'Large current-loop geometry can increase magnetic coupling; this proxy does not model the actual return path.',
      confidence: 'low',
      method: 'engineering-estimate',
      measured: quantity(area, 'mm2'),
      limit: quantity(profile.limits.maximumLoopProxyMm2, 'mm2'),
      remediation: 'Shorten the route and verify a close continuous return path.',
    });
}

function checkVoltageSpacing(
  board: BoardReadModel,
  profile: BoardAnalysisProfile,
  ids: Map<string, number>,
  add: Add,
): void {
  const configured = profile.nets.filter((net) => net.voltageV !== undefined);
  for (let i = 0; i < configured.length; i++)
    for (let j = i + 1; j < configured.length; j++) {
      const left = configured[i]!;
      const right = configured[j]!;
      const required =
        Math.abs(left.voltageV! - right.voltageV!) * profile.limits.minimumClearanceMmPerVolt;
      if (required === 0) continue;
      const leftTracks = board.tracks.filter((track) => track.netId === ids.get(left.net));
      const rightTracks = board.tracks.filter((track) => track.netId === ids.get(right.net));
      if (!leftTracks.length || !rightTracks.length) continue;
      const measured = Math.min(
        ...leftTracks.flatMap((a) =>
          rightTracks.map((b) => segmentDistance(a, b) - a.widthMm / 2 - b.widthMm / 2),
        ),
      );
      if (measured < required)
        add({
          code: 'ELECTRICAL_VOLTAGE_SPACING',
          severity: 'error',
          category: 'power',
          geometryIds: [
            ...leftTracks.map((track) => track.id),
            ...rightTracks.map((track) => track.id),
          ].sort(),
          message: `${left.net}/${right.net} copper spacing is ${format(measured)} mm.`,
          rationale:
            'The governed voltage-gradient rule provides a conservative geometric screening limit.',
          confidence: 'medium',
          method: 'engineering-estimate',
          measured: quantity(measured, 'mm'),
          limit: quantity(required, 'mm'),
          remediation:
            'Increase copper spacing or provide an approved insulation/standards calculation.',
        });
    }
}

function checkSensitiveSeparation(
  board: BoardReadModel,
  profile: BoardAnalysisProfile,
  ids: Map<string, number>,
  add: Add,
): void {
  const sensitive = profile.nets.filter((net) => net.role === 'sensitive');
  const aggressors = profile.nets.filter((net) =>
    ['power', 'clock', 'high-speed'].includes(net.role),
  );
  for (const victim of sensitive)
    for (const aggressor of aggressors) {
      const victimTracks = board.tracks.filter((track) => track.netId === ids.get(victim.net));
      const aggressorTracks = board.tracks.filter(
        (track) => track.netId === ids.get(aggressor.net),
      );
      if (!victimTracks.length || !aggressorTracks.length) continue;
      const measured = Math.min(
        ...victimTracks.flatMap((a) =>
          aggressorTracks.map((b) => segmentDistance(a, b) - a.widthMm / 2 - b.widthMm / 2),
        ),
      );
      if (measured < profile.limits.minimumSensitiveSeparationMm)
        add({
          code: 'EMC_SENSITIVE_DOMAIN_SEPARATION',
          severity: 'warning',
          category: 'emc',
          net: victim.net,
          geometryIds: [
            ...victimTracks.map((track) => track.id),
            ...aggressorTracks.map((track) => track.id),
          ].sort(),
          message: `${victim.net} is ${format(measured)} mm from ${aggressor.net}.`,
          rationale: 'Physical separation reduces capacitive and inductive coupling risk.',
          confidence: 'medium',
          method: 'geometric',
          measured: quantity(measured, 'mm'),
          limit: quantity(profile.limits.minimumSensitiveSeparationMm, 'mm'),
          remediation:
            'Increase separation, add grounded shielding copper, or provide SI evidence.',
        });
    }
}

function minimumCopperWeight(board: BoardReadModel, layers: string[]): number {
  const values = board.stackup.layers
    .filter((layer) => layers.includes(layer.name))
    .flatMap((layer) => (layer.copperWeightOz === null ? [] : [layer.copperWeightOz]));
  return values.length ? Math.min(...values) : 1;
}
function currentCapacity(widthMm: number, oz: number, riseC: number, layers: string[]): number {
  const areaMil2 = (widthMm / 0.0254) * (oz * 1.37);
  const k = layers.some((layer) => /^(F|B)\.Cu$/.test(layer)) ? 0.048 : 0.024;
  return k * riseC ** 0.44 * areaMil2 ** 0.725;
}
function temperatureRise(currentA: number, widthMm: number, oz: number, layers: string[]): number {
  if (currentA === 0) return 0;
  const areaMil2 = (widthMm / 0.0254) * (oz * 1.37);
  const k = layers.some((layer) => /^(F|B)\.Cu$/.test(layer)) ? 0.048 : 0.024;
  return (currentA / (k * areaMil2 ** 0.725)) ** (1 / 0.44);
}
function segmentDistance(a: Track, b: Track): number {
  if (segmentsIntersect(a, b)) return 0;
  return Math.min(
    pointSegment(a.start, b),
    pointSegment(a.end, b),
    pointSegment(b.start, a),
    pointSegment(b.end, a),
  );
}
function segmentsIntersect(a: Track, b: Track): boolean {
  const orient = (
    p: { x: number; y: number },
    q: { x: number; y: number },
    r: { x: number; y: number },
  ) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orient(a.start, a.end, b.start);
  const o2 = orient(a.start, a.end, b.end);
  const o3 = orient(b.start, b.end, a.start);
  const o4 = orient(b.start, b.end, a.end);
  const on = (
    p: { x: number; y: number },
    q: { x: number; y: number },
    r: { x: number; y: number },
  ) =>
    q.x >= Math.min(p.x, r.x) &&
    q.x <= Math.max(p.x, r.x) &&
    q.y >= Math.min(p.y, r.y) &&
    q.y <= Math.max(p.y, r.y);
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  return (
    (o1 === 0 && on(a.start, b.start, a.end)) ||
    (o2 === 0 && on(a.start, b.end, a.end)) ||
    (o3 === 0 && on(b.start, a.start, b.end)) ||
    (o4 === 0 && on(b.start, a.end, b.end))
  );
}
function pointSegment(point: { x: number; y: number }, line: Track): number {
  const dx = line.end.x - line.start.x;
  const dy = line.end.y - line.start.y;
  const length2 = dx * dx + dy * dy;
  const t =
    length2 === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((point.x - line.start.x) * dx + (point.y - line.start.y) * dy) / length2),
        );
  return Math.hypot(point.x - (line.start.x + t * dx), point.y - (line.start.y + t * dy));
}
function boardBounds(board: BoardReadModel) {
  const points = board.graphics
    .filter((item) => item.layer === 'Edge.Cuts')
    .flatMap((item) => item.points);
  return points.length < 2
    ? null
    : {
        minX: Math.min(...points.map((p) => p.x)),
        maxX: Math.max(...points.map((p) => p.x)),
        minY: Math.min(...points.map((p) => p.y)),
        maxY: Math.max(...points.map((p) => p.y)),
      };
}
function length(track: Track) {
  return Math.hypot(track.end.x - track.start.x, track.end.y - track.start.y);
}
function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}
function quantity(value: number, unit: string) {
  return { value, unit };
}
function format(value: number) {
  return Number(value.toPrecision(6)).toString();
}
