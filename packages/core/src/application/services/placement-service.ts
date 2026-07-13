import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  placementAnalysisReportSchema,
  placementProfileSchema,
  placementProposalSchema,
  type BoardReadModel,
  type PlacementAnalysisReport,
  type PlacementProfile,
  type PlacementProposal,
} from '@pcb/contracts';
import type { BoardReaderPort } from '../ports/board-reader-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

type Finding = PlacementAnalysisReport['findings'][number];
type Point = { x: number; y: number };
type Placed = PlacementProfile['components'][number] & { position: Point; rotationDeg: number };

export class PlacementService {
  public constructor(
    private readonly boards: BoardReaderPort,
    private readonly documents: StructuredDocumentPort,
  ) {}

  public async analyze(boardPath: string, profilePath: string): Promise<PlacementAnalysisReport> {
    const [board, profile] = await this.load(boardPath, profilePath);
    return analyzePlacement(board, profile);
  }

  public async propose(boardPath: string, profilePath: string): Promise<PlacementProposal> {
    const [board, profile] = await this.load(boardPath, profilePath);
    const footprints = new Map(board.footprints.map((item) => [item.reference, item]));
    const findings: Finding[] = [];
    const placed = new Map<string, Placed>();
    const fixedReferences = new Set(
      profile.components.filter((item) => item.fixed).map((item) => item.reference),
    );
    findings.push(
      ...analyzePlacement(board, profile).findings.filter(
        (item) =>
          item.severity === 'error' &&
          (item.code === 'PLACEMENT_REFERENCE_MISSING' ||
            item.code === 'PLACEMENT_HEIGHT_LIMIT' ||
            (item.references.every((reference) => fixedReferences.has(reference)) &&
              [
                'PLACEMENT_EDGE_CLEARANCE',
                'PLACEMENT_ORIENTATION',
                'PLACEMENT_PREFERRED_REGION',
              ].includes(item.code))),
      ),
    );

    for (const configured of profile.components.filter((item) => item.fixed)) {
      const footprint = footprints.get(configured.reference);
      if (footprint)
        placed.set(configured.reference, {
          ...configured,
          position: footprint.position,
          rotationDeg: footprint.rotationDeg ?? 0,
        });
    }

    const movable = profile.components
      .filter((item) => !item.fixed)
      .sort(
        (a, b) =>
          rolePriority(a.role) - rolePriority(b.role) || a.reference.localeCompare(b.reference),
      );
    const relationshipsByReference = new Map(
      profile.components.map((component) => [
        component.reference,
        profile.relationships.filter(
          (relationship) =>
            relationship.from === component.reference || relationship.to === component.reference,
        ),
      ]),
    );
    for (const configured of movable) {
      const footprint = footprints.get(configured.reference);
      if (!footprint) {
        findings.push(
          finding('PLACEMENT_REFERENCE_MISSING', 'error', [configured.reference], {
            message: `${configured.reference} does not exist on the board.`,
            rationale: 'A proposal cannot place an unresolved component reference.',
            confidence: 'high',
            remediation: 'Correct the profile reference or board population.',
          }),
        );
        continue;
      }
      const rotationDeg = configured.requiredRotationDeg ?? footprint.rotationDeg ?? 0;
      const candidates = candidatePoints(configured, profile);
      const selected = candidates
        .filter((position) =>
          insideRegion(
            envelope(configured, position, rotationDeg),
            profile.boardRegion,
            profile.limits.edgeClearanceMm,
          ),
        )
        .filter((position) =>
          [...placed.values()].every(
            (other) =>
              boxClearance(
                envelope(configured, position, rotationDeg),
                envelope(other, other.position, other.rotationDeg),
              ) >= requiredClearance(profile),
          ),
        )
        .sort(
          (a, b) =>
            candidateScore(
              configured,
              a,
              footprint.position,
              placed,
              relationshipsByReference.get(configured.reference) ?? [],
            ) -
              candidateScore(
                configured,
                b,
                footprint.position,
                placed,
                relationshipsByReference.get(configured.reference) ?? [],
              ) ||
            a.x - b.x ||
            a.y - b.y,
        )[0];
      const position = selected ?? footprint.position;
      if (!selected)
        findings.push(
          finding('PLACEMENT_NO_FEASIBLE_CANDIDATE', 'error', [configured.reference], {
            message: `No collision-free grid candidate was found for ${configured.reference}.`,
            rationale: 'The governed region, envelope, and clearances leave no feasible location.',
            confidence: 'high',
            remediation:
              'Relax an approved constraint, enlarge the region, or revise component ordering.',
          }),
        );
      placed.set(configured.reference, { ...configured, position, rotationDeg });
    }

    const collisions = collisionsFor([...placed.values()], profile);
    for (const collision of collisions)
      findings.push(
        finding('PLACEMENT_COLLISION', 'error', [collision.left, collision.right], {
          message: `${collision.left} and ${collision.right} violate placement clearance.`,
          rationale:
            'Versioned component envelopes overlap or lack the required assembly/rework gap.',
          confidence: 'high',
          measuredMm: collision.clearanceMm,
          limitMm: collision.requiredMm,
          remediation: 'Separate the cited component envelopes before approval.',
        }),
      );
    for (const relationship of profile.relationships) {
      const from = placed.get(relationship.from);
      const to = placed.get(relationship.to);
      if (!from || !to) continue;
      const separation = distance(from.position, to.position);
      if (
        relationship.maximumDistanceMm !== undefined &&
        separation > relationship.maximumDistanceMm
      )
        findings.push(
          finding(
            relationshipCode(relationship.kind, 'MAX'),
            'error',
            [relationship.from, relationship.to],
            {
              message: `${relationship.id} remains ${format(separation)} mm after proposal.`,
              relationshipId: relationship.id,
              rationale: relationshipRationale(relationship.kind),
              confidence: 'high',
              measuredMm: separation,
              limitMm: relationship.maximumDistanceMm,
              remediation: 'Revise the constraints or component regions before approval.',
            },
          ),
        );
      if (
        relationship.minimumDistanceMm !== undefined &&
        separation < relationship.minimumDistanceMm
      )
        findings.push(
          finding(
            relationshipCode(relationship.kind, 'MIN'),
            'error',
            [relationship.from, relationship.to],
            {
              message: `${relationship.id} remains ${format(separation)} mm after proposal.`,
              relationshipId: relationship.id,
              rationale: relationshipRationale(relationship.kind),
              confidence: 'high',
              measuredMm: separation,
              limitMm: relationship.minimumDistanceMm,
              remediation: 'Revise the constraints or component regions before approval.',
            },
          ),
        );
    }

    const moves: PlacementProposal['moves'] = [];
    for (const item of [...placed.values()].sort((a, b) =>
      a.reference.localeCompare(b.reference),
    )) {
      const footprint = footprints.get(item.reference)!;
      const from = {
        x: footprint.position.x,
        y: footprint.position.y,
        rotationDeg: footprint.rotationDeg ?? 0,
      };
      const to = { ...item.position, rotationDeg: item.rotationDeg };
      if (distance(from, to) > 1e-9 || angleDelta(from.rotationDeg, to.rotationDeg) > 1e-9)
        moves.push({
          reference: item.reference,
          from,
          to,
          rationale: proposalRationale(item, profile),
          confidence:
            item.preferredRegion || item.requiredRotationDeg !== undefined ? 'high' : 'medium',
        });
    }
    const semanticDiff = moves.map((move) => ({
      reference: move.reference,
      fields: [
        ...(distance(move.from, move.to) > 1e-9 ? (['position'] as const) : []),
        ...(angleDelta(move.from.rotationDeg, move.to.rotationDeg) > 1e-9
          ? (['rotation'] as const)
          : []),
      ],
      displacementMm: distance(move.from, move.to),
    }));
    findings.sort(compareFinding);
    const base = {
      schemaVersion: '1.0' as const,
      profile: profile.name,
      sourcePath: board.sourcePath,
      sourceHash: board.sourceHash,
      units: 'mm' as const,
      approvalRequired: true as const,
      applyAvailable: false as const,
      assumptions: assumptions(),
      moves,
      semanticDiff,
      collisions,
      findings,
      readyForApproval: !findings.some((item) => item.severity === 'error'),
    };
    return placementProposalSchema.parse({
      ...base,
      proposalHash: `sha256:${hash(canonical({ profileInput: profile, ...base }))}`,
    });
  }

  private async load(
    boardPath: string,
    profilePath: string,
  ): Promise<[BoardReadModel, PlacementProfile]> {
    try {
      const [board, profile] = await Promise.all([
        this.boards.read(boardPath),
        this.documents.load(profilePath),
      ]);
      return [board, placementProfileSchema.parse(profile)];
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Placement profile is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

function analyzePlacement(
  board: BoardReadModel,
  profile: PlacementProfile,
): PlacementAnalysisReport {
  const findings: Finding[] = [];
  const footprints = new Map(board.footprints.map((item) => [item.reference, item]));
  const placed: Placed[] = [];
  for (const configured of profile.components) {
    const footprint = footprints.get(configured.reference);
    if (!footprint) {
      findings.push(
        finding('PLACEMENT_REFERENCE_MISSING', 'error', [configured.reference], {
          message: `${configured.reference} does not exist on the board.`,
          rationale: 'Every governed placement metric must resolve to board geometry.',
          confidence: 'high',
          remediation: 'Correct the profile reference or board population.',
        }),
      );
      continue;
    }
    placed.push({
      ...configured,
      position: footprint.position,
      rotationDeg: footprint.rotationDeg ?? 0,
    });
  }
  for (const footprint of board.footprints)
    if (!profile.components.some((item) => item.reference === footprint.reference))
      findings.push(
        finding('PLACEMENT_COMPONENT_UNGOVERNED', 'warning', [footprint.reference], {
          message: `${footprint.reference} has no placement envelope or role.`,
          rationale:
            'Courtyard, rework, height, and functional metrics require explicit governed inputs.',
          confidence: 'high',
          remediation: 'Add the component to the versioned placement profile.',
        }),
      );

  const required = requiredClearance(profile);
  const components = placed
    .map((item) => {
      const body = envelope(item, item.position, item.rotationDeg);
      const edge = edgeClearance(body, profile.boardRegion);
      const others = placed.filter((other) => other.reference !== item.reference);
      const nearest = others.length
        ? Math.min(
            ...others.map((other) =>
              boxClearance(body, envelope(other, other.position, other.rotationDeg)),
            ),
          )
        : null;
      if (edge < profile.limits.edgeClearanceMm)
        findings.push(
          finding('PLACEMENT_EDGE_CLEARANCE', 'error', [item.reference], {
            message: `${item.reference} edge clearance is ${format(edge)} mm.`,
            rationale: 'Assembly and enclosure access require the governed board-edge clearance.',
            confidence: 'high',
            measuredMm: edge,
            limitMm: profile.limits.edgeClearanceMm,
            remediation: 'Move the component inward or approve a smaller edge allowance.',
          }),
        );
      if (item.heightMm > profile.limits.maximumComponentHeightMm)
        findings.push(
          finding('PLACEMENT_HEIGHT_LIMIT', 'error', [item.reference], {
            message: `${item.reference} height is ${format(item.heightMm)} mm.`,
            rationale: 'The component exceeds the governed assembly/enclosure height.',
            confidence: 'high',
            measuredMm: item.heightMm,
            limitMm: profile.limits.maximumComponentHeightMm,
            remediation: 'Select a lower package or revise the mechanical envelope.',
          }),
        );
      if (
        item.requiredRotationDeg !== undefined &&
        angleDelta(item.rotationDeg, item.requiredRotationDeg) > 0.01
      )
        findings.push(
          finding('PLACEMENT_ORIENTATION', 'error', [item.reference], {
            message: `${item.reference} rotation is ${format(item.rotationDeg)} degrees.`,
            rationale:
              'Connector, airflow, polarity, or signal-flow intent fixes this orientation.',
            confidence: 'high',
            measuredDeg: angleDelta(item.rotationDeg, item.requiredRotationDeg),
            limitDeg: 0.01,
            remediation: `Rotate ${item.reference} to ${item.requiredRotationDeg} degrees.`,
          }),
        );
      if (item.preferredRegion && !insideRegion(body, item.preferredRegion, 0))
        findings.push(
          finding(
            'PLACEMENT_PREFERRED_REGION',
            item.role === 'connector' ? 'error' : 'warning',
            [item.reference],
            {
              message: `${item.reference} is outside its preferred region.`,
              rationale:
                'The region captures connector access, functional grouping, or sensitive placement intent.',
              confidence: 'high',
              remediation: 'Move the complete component envelope into its governed region.',
            },
          ),
        );
      return {
        reference: item.reference,
        role: item.role,
        group: item.group,
        fixed: item.fixed,
        position: item.position,
        rotationDeg: item.rotationDeg,
        edgeClearanceMm: edge,
        nearestClearanceMm: nearest,
        heightMm: item.heightMm,
        thermalClass: item.thermalClass,
        noiseClass: item.noiseClass,
      };
    })
    .sort((a, b) => a.reference.localeCompare(b.reference));

  for (const collision of collisionsFor(placed, profile))
    findings.push(
      finding('PLACEMENT_COLLISION', 'error', [collision.left, collision.right], {
        message: `${collision.left} and ${collision.right} clearance is ${format(collision.clearanceMm)} mm.`,
        rationale: 'Versioned envelopes require courtyard plus rework clearance.',
        confidence: 'high',
        measuredMm: collision.clearanceMm,
        limitMm: required,
        remediation: 'Separate the cited component envelopes.',
      }),
    );

  const relationships = profile.relationships
    .flatMap((relationship) => {
      const from = placed.find((item) => item.reference === relationship.from);
      const to = placed.find((item) => item.reference === relationship.to);
      if (!from || !to) return [];
      const separation = distance(from.position, to.position);
      if (
        relationship.maximumDistanceMm !== undefined &&
        separation > relationship.maximumDistanceMm
      )
        findings.push(
          finding(
            relationshipCode(relationship.kind, 'MAX'),
            'error',
            [relationship.from, relationship.to],
            {
              message: `${relationship.id} distance is ${format(separation)} mm.`,
              relationshipId: relationship.id,
              rationale: relationshipRationale(relationship.kind),
              confidence: 'high',
              measuredMm: separation,
              limitMm: relationship.maximumDistanceMm,
              remediation:
                'Reduce the cited center-to-center distance or revise the governed relationship.',
            },
          ),
        );
      if (
        relationship.minimumDistanceMm !== undefined &&
        separation < relationship.minimumDistanceMm
      )
        findings.push(
          finding(
            relationshipCode(relationship.kind, 'MIN'),
            'error',
            [relationship.from, relationship.to],
            {
              message: `${relationship.id} distance is ${format(separation)} mm.`,
              relationshipId: relationship.id,
              rationale: relationshipRationale(relationship.kind),
              confidence: 'high',
              measuredMm: separation,
              limitMm: relationship.minimumDistanceMm,
              remediation:
                'Increase the cited center-to-center distance or revise the governed relationship.',
            },
          ),
        );
      return [{ ...relationship, distanceMm: separation }];
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const [group, members] of groups(placed)) {
    if (members.length < 2) continue;
    const center = {
      x: average(members.map((item) => item.position.x)),
      y: average(members.map((item) => item.position.y)),
    };
    const spread = Math.max(...members.map((item) => distance(item.position, center)));
    if (spread > profile.limits.maximumGroupSpreadMm)
      findings.push(
        finding('PLACEMENT_GROUP_SPREAD', 'warning', members.map((item) => item.reference).sort(), {
          message: `Functional group ${group} radius is ${format(spread)} mm.`,
          rationale:
            'Compact functional groups reduce loop area and improve reviewability and rework.',
          confidence: 'medium',
          measuredMm: spread,
          limitMm: profile.limits.maximumGroupSpreadMm,
          remediation:
            'Cluster the group while preserving thermal and noise separation constraints.',
        }),
      );
  }
  for (const item of placed.filter((component) => component.thermalClass === 'high'))
    if (
      !profile.relationships.some(
        (relationship) =>
          relationship.kind === 'thermal-separation' &&
          (relationship.from === item.reference || relationship.to === item.reference),
      )
    )
      findings.push(
        finding('PLACEMENT_THERMAL_EVIDENCE_GAP', 'warning', [item.reference], {
          message: `${item.reference} is a high-thermal component without a separation relationship.`,
          rationale: 'High heat sources require an explicit governed spacing or cooling decision.',
          confidence: 'high',
          remediation:
            'Add a thermal-separation relationship or document the approved cooling path.',
        }),
      );
  const quiet = placed.filter((component) => component.noiseClass === 'quiet');
  for (const item of placed.filter((component) => component.noiseClass === 'noisy'))
    if (
      quiet.length > 0 &&
      !profile.relationships.some(
        (relationship) =>
          relationship.kind === 'noise-isolation' &&
          (relationship.from === item.reference || relationship.to === item.reference),
      )
    )
      findings.push(
        finding('PLACEMENT_NOISE_EVIDENCE_GAP', 'warning', [item.reference], {
          message: `${item.reference} is noisy but has no isolation relationship to a quiet function.`,
          rationale: 'Noise-sensitive placement requires an explicit physical-isolation decision.',
          confidence: 'medium',
          remediation:
            'Add a noise-isolation relationship to the affected quiet component or group.',
        }),
      );
  findings.sort(compareFinding);
  return placementAnalysisReportSchema.parse({
    schemaVersion: '1.0',
    profile: profile.name,
    sourcePath: board.sourcePath,
    sourceHash: board.sourceHash,
    units: 'mm',
    assumptions: assumptions(),
    components,
    relationships,
    findings,
    passed: !findings.some((item) => item.severity === 'error'),
  });
}

function candidatePoints(
  component: PlacementProfile['components'][number],
  profile: PlacementProfile,
): Point[] {
  const regions = component.preferredRegion
    ? [component.preferredRegion, profile.boardRegion]
    : [profile.boardRegion];
  const points = new Map<string, Point>();
  for (const region of regions)
    for (let x = snapUp(region.min.x, profile.gridMm); x <= region.max.x; x += profile.gridMm)
      for (let y = snapUp(region.min.y, profile.gridMm); y <= region.max.y; y += profile.gridMm)
        points.set(`${format(x)},${format(y)}`, { x, y });
  return [...points.values()];
}

function candidateScore(
  component: PlacementProfile['components'][number],
  candidate: Point,
  current: Point,
  placed: Map<string, Placed>,
  relationships: PlacementProfile['relationships'],
): number {
  let score = distance(candidate, current) * 0.05;
  for (const relation of relationships) {
    const otherReference = relation.from === component.reference ? relation.to : relation.from;
    const other = placed.get(otherReference);
    if (!other) continue;
    const measured = distance(candidate, other.position);
    if (relation.maximumDistanceMm !== undefined)
      score += Math.max(0, measured - relation.maximumDistanceMm) * relation.weight;
    if (relation.minimumDistanceMm !== undefined)
      score += Math.max(0, relation.minimumDistanceMm - measured) * relation.weight;
    if (relation.kind === 'signal-flow' || relation.kind === 'decoupling')
      score += measured * relation.weight * 0.01;
  }
  if (component.preferredRegion && !pointInside(candidate, component.preferredRegion))
    score += 10_000;
  return score;
}

function envelope(
  component: Pick<Placed, 'widthMm' | 'depthMm'>,
  position: Point,
  rotationDeg: number,
) {
  const radians = (rotationDeg * Math.PI) / 180;
  const width =
    Math.abs(component.widthMm * Math.cos(radians)) +
    Math.abs(component.depthMm * Math.sin(radians));
  const height =
    Math.abs(component.widthMm * Math.sin(radians)) +
    Math.abs(component.depthMm * Math.cos(radians));
  return {
    min: { x: position.x - width / 2, y: position.y - height / 2 },
    max: { x: position.x + width / 2, y: position.y + height / 2 },
  };
}

function insideRegion(
  box: ReturnType<typeof envelope>,
  region: PlacementProfile['boardRegion'],
  clearance: number,
): boolean {
  return (
    box.min.x >= region.min.x + clearance &&
    box.min.y >= region.min.y + clearance &&
    box.max.x <= region.max.x - clearance &&
    box.max.y <= region.max.y - clearance
  );
}
function pointInside(point: Point, region: PlacementProfile['boardRegion']): boolean {
  return (
    point.x >= region.min.x &&
    point.x <= region.max.x &&
    point.y >= region.min.y &&
    point.y <= region.max.y
  );
}
function edgeClearance(box: ReturnType<typeof envelope>, region: PlacementProfile['boardRegion']) {
  return Math.min(
    box.min.x - region.min.x,
    box.min.y - region.min.y,
    region.max.x - box.max.x,
    region.max.y - box.max.y,
  );
}
function boxClearance(a: ReturnType<typeof envelope>, b: ReturnType<typeof envelope>) {
  const x = Math.max(0, b.min.x - a.max.x, a.min.x - b.max.x);
  const y = Math.max(0, b.min.y - a.max.y, a.min.y - b.max.y);
  if (x > 0 || y > 0) return Math.hypot(x, y);
  return Math.max(b.min.x - a.max.x, a.min.x - b.max.x, b.min.y - a.max.y, a.min.y - b.max.y);
}
function collisionsFor(placed: Placed[], profile: PlacementProfile) {
  const collisions: PlacementProposal['collisions'] = [];
  for (let left = 0; left < placed.length; left++)
    for (let right = left + 1; right < placed.length; right++) {
      const a = placed[left]!;
      const b = placed[right]!;
      const clearance = boxClearance(
        envelope(a, a.position, a.rotationDeg),
        envelope(b, b.position, b.rotationDeg),
      );
      const required = requiredClearance(profile);
      if (clearance < required)
        collisions.push({
          left: a.reference,
          right: b.reference,
          clearanceMm: clearance,
          requiredMm: required,
        });
    }
  return collisions.sort((a, b) => a.left.localeCompare(b.left) || a.right.localeCompare(b.right));
}

function finding(
  code: string,
  severity: Finding['severity'],
  references: string[],
  value: Omit<Finding, 'id' | 'code' | 'severity' | 'references'>,
): Finding {
  return {
    id: `placement:${hash(`${code}|${references.slice().sort().join(',')}|${value.relationshipId ?? ''}`).slice(0, 20)}`,
    code,
    severity,
    references: references.slice().sort(),
    ...value,
  };
}
function compareFinding(a: Finding, b: Finding) {
  return a.code.localeCompare(b.code) || a.id.localeCompare(b.id);
}
function relationshipCode(kind: string, bound: 'MIN' | 'MAX') {
  return `PLACEMENT_${kind.replaceAll('-', '_').toUpperCase()}_${bound}_DISTANCE`;
}
function relationshipRationale(kind: PlacementProfile['relationships'][number]['kind']) {
  const rationales = {
    decoupling: 'Local energy storage must minimize the current-loop path to the supplied device.',
    'signal-flow': 'Physical order and distance should follow the governed signal path.',
    'connector-access': 'Connector access requires alignment with its mechanical interface.',
    'thermal-separation':
      'Heat sources require separation to reduce local temperature concentration.',
    'noise-isolation': 'Noisy and sensitive functions require physical isolation.',
  };
  return rationales[kind];
}
function proposalRationale(component: Placed, profile: PlacementProfile): string[] {
  const values = [`Place ${component.role} component on the governed ${profile.gridMm} mm grid.`];
  if (component.preferredRegion) values.push('Keep the full envelope inside its preferred region.');
  if (component.group) values.push(`Preserve functional group ${component.group}.`);
  if (
    profile.relationships.some(
      (item) => item.from === component.reference || item.to === component.reference,
    )
  )
    values.push('Optimize its versioned proximity and isolation relationships.');
  return values;
}
function groups(placed: Placed[]) {
  const result = new Map<string, Placed[]>();
  for (const item of placed)
    if (item.group) result.set(item.group, [...(result.get(item.group) ?? []), item]);
  return [...result.entries()].sort(([a], [b]) => a.localeCompare(b));
}
function assumptions() {
  return [
    'Component geometry uses profile-controlled rotated rectangular envelopes in millimetres.',
    'Distances are center-to-center unless explicitly reported as envelope clearance.',
    'Courtyard and rework limits are conservative profile inputs because courtyard primitives are not normalized yet.',
    'Proposals are read-only semantic previews; apply remains unavailable until explicit transaction approval exists.',
  ];
}
function requiredClearance(profile: PlacementProfile) {
  return profile.limits.courtyardClearanceMm + profile.limits.reworkClearanceMm;
}
function rolePriority(role: PlacementProfile['components'][number]['role']) {
  return [
    'connector',
    'power',
    'high-speed',
    'analog',
    'decoupling',
    'passive',
    'test',
    'general',
  ].indexOf(role);
}
function angleDelta(a: number, b: number) {
  const delta = Math.abs((((a - b) % 360) + 360) % 360);
  return Math.min(delta, 360 - delta);
}
function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function average(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
function snapUp(value: number, grid: number) {
  return Math.ceil(value / grid) * grid;
}
function format(value: number) {
  return Number(value.toPrecision(6)).toString();
}
function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
