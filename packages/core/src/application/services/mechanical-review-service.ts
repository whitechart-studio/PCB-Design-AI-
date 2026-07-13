import { ZodError } from 'zod';
import {
  mechanicalReviewProfileSchema,
  mechanicalReviewReportSchema,
  type BoardReadModel,
  type MechanicalReviewProfile,
  type MechanicalReviewReport,
} from '@pcb/contracts';
import type { BoardReaderPort } from '../ports/board-reader-port.js';
import type { MechanicalArtifactExporterPort } from '../ports/mechanical-artifact-exporter-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

type Body = MechanicalReviewReport['bodies'][number];
type Finding = MechanicalReviewReport['findings'][number];
type Box = Pick<Body, 'min' | 'max'>;

export class MechanicalReviewService {
  public constructor(
    private readonly boards: BoardReaderPort,
    private readonly documents: StructuredDocumentPort,
    private readonly exporter: MechanicalArtifactExporterPort,
  ) {}

  public async review(
    boardPath: string,
    profilePath: string,
    outputDirectory: string,
  ): Promise<MechanicalReviewReport> {
    const [board, profile] = await Promise.all([
      this.boards.read(boardPath),
      this.load(profilePath),
    ]);
    const findings: Finding[] = [];
    const modelInventory = board.footprints
      .map((footprint) => ({
        reference: footprint.reference,
        models: (footprint.models ?? []).map((model) => model.path).sort(),
        status: footprint.models?.length ? ('present' as const) : ('missing' as const),
      }))
      .sort((a, b) => a.reference.localeCompare(b.reference));
    for (const item of modelInventory)
      if (item.status === 'missing')
        findings.push({
          code: 'MECHANICAL_MODEL_MISSING',
          severity: profile.requireModels ? 'error' : 'warning',
          reference: item.reference,
          message: `${item.reference} has no normalized 3D model reference.`,
          remediation: 'Assign and govern a STEP/VRML model or record an approved exception.',
        });

    const footprints = new Map(board.footprints.map((item) => [item.reference, item]));
    const bodies: Body[] = [];
    for (const configured of profile.componentBodies) {
      const footprint = footprints.get(configured.reference);
      if (!footprint) {
        findings.push({
          code: 'MECHANICAL_BODY_REFERENCE_MISSING',
          severity: 'error',
          reference: configured.reference,
          message: `Configured body ${configured.reference} does not exist on the board.`,
          remediation: 'Correct the profile reference or board population.',
        });
        continue;
      }
      bodies.push(bodyBox(board, footprint, configured));
    }
    bodies.sort((a, b) => a.reference.localeCompare(b.reference));

    for (const body of bodies) {
      const configured = profile.componentBodies.find((item) => item.reference === body.reference)!;
      const required = profile.enclosure.wallClearanceMm + configured.clearanceMm;
      const clearance = insideClearance(body, profile.enclosure.interior);
      if (clearance < required)
        findings.push({
          code: 'MECHANICAL_ENCLOSURE_CLEARANCE',
          severity: 'error',
          reference: body.reference,
          message: `${body.reference} enclosure clearance is ${format(clearance)} mm.`,
          measuredMm: clearance,
          limitMm: required,
          remediation:
            'Move the component, enlarge the enclosure, or reduce the governed clearance with evidence.',
        });
      for (const keepout of profile.enclosure.keepoutVolumes) {
        const clearance = boxClearance(body, keepout);
        if (clearance < configured.clearanceMm)
          findings.push({
            code: 'MECHANICAL_KEEPOUT_COLLISION',
            severity: 'error',
            reference: body.reference,
            relatedId: keepout.id,
            message: `${body.reference} violates keepout ${keepout.id}.`,
            measuredMm: clearance,
            limitMm: configured.clearanceMm,
            remediation: 'Move the body or revise the versioned keepout volume.',
          });
      }
      if (
        configured.connector &&
        !profile.enclosure.cableAccessVolumes.some((volume) => boxesOverlap(body, volume))
      )
        findings.push({
          code: 'MECHANICAL_CABLE_ACCESS',
          severity: 'error',
          reference: body.reference,
          message: `${body.reference} does not intersect a declared cable-access volume.`,
          remediation: 'Align the connector with a versioned enclosure access volume.',
        });
    }

    const collisions: MechanicalReviewReport['collisions'] = [];
    for (let left = 0; left < bodies.length; left++)
      for (let right = left + 1; right < bodies.length; right++) {
        const a = bodies[left]!;
        const b = bodies[right]!;
        const clearance = boxClearance(a, b);
        const required = Math.max(
          profile.componentBodies.find((item) => item.reference === a.reference)!.clearanceMm,
          profile.componentBodies.find((item) => item.reference === b.reference)!.clearanceMm,
        );
        if (clearance < required) {
          collisions.push({ left: a.reference, right: b.reference, clearanceMm: clearance });
          findings.push({
            code: 'MECHANICAL_BODY_COLLISION',
            severity: 'error',
            reference: a.reference,
            relatedId: b.reference,
            message: `${a.reference} and ${b.reference} clearance is ${format(clearance)} mm.`,
            measuredMm: clearance,
            limitMm: required,
            remediation: 'Separate the bodies or update the governed body envelopes.',
          });
        }
      }

    checkMountingHoles(board, profile, findings);
    const exported = await this.exporter.exportArtifacts({
      boardPath,
      sourceHash: board.sourceHash,
      outputDirectory,
      profile,
    });
    return mechanicalReviewReportSchema.parse({
      schemaVersion: '1.0',
      profile: profile.name,
      sourcePath: board.sourcePath,
      sourceHash: board.sourceHash,
      units: 'mm',
      assumptions: [
        'Component bodies are governed rotated axis-aligned bounding boxes in board coordinates.',
        'Board Z spans 0 mm to the declared board thickness; bottom-side bodies extend below Z=0.',
        'Collision checks are deterministic envelope screening, not exact boundary-representation analysis.',
      ],
      modelInventory,
      bodies,
      collisions,
      findings: findings.sort(
        (a, b) =>
          a.code.localeCompare(b.code) ||
          (a.reference ?? '').localeCompare(b.reference ?? '') ||
          (a.relatedId ?? '').localeCompare(b.relatedId ?? ''),
      ),
      ...exported,
      passed: !findings.some((item) => item.severity === 'error'),
    });
  }

  private async load(path: string): Promise<MechanicalReviewProfile> {
    try {
      return mechanicalReviewProfileSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Mechanical review profile is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

function bodyBox(
  board: BoardReadModel,
  footprint: BoardReadModel['footprints'][number],
  configured: MechanicalReviewProfile['componentBodies'][number],
): Body {
  const rotation = footprint.rotationDeg ?? 0;
  const radians = (rotation * Math.PI) / 180;
  const width =
    Math.abs(configured.widthMm * Math.cos(radians)) +
    Math.abs(configured.depthMm * Math.sin(radians));
  const depth =
    Math.abs(configured.widthMm * Math.sin(radians)) +
    Math.abs(configured.depthMm * Math.cos(radians));
  const x =
    footprint.position.x +
    configured.offsetMm.x * Math.cos(radians) -
    configured.offsetMm.y * Math.sin(radians);
  const y =
    footprint.position.y +
    configured.offsetMm.x * Math.sin(radians) +
    configured.offsetMm.y * Math.cos(radians);
  const bottom = footprint.layer.startsWith('B.');
  const minZ = bottom
    ? -configured.heightMm - configured.offsetMm.z
    : board.thicknessMm + configured.offsetMm.z;
  const maxZ = bottom ? -configured.offsetMm.z : minZ + configured.heightMm;
  return {
    reference: footprint.reference,
    min: { x: x - width / 2, y: y - depth / 2, z: minZ },
    max: { x: x + width / 2, y: y + depth / 2, z: maxZ },
    rotationDeg: rotation,
  };
}

function checkMountingHoles(
  board: BoardReadModel,
  profile: MechanicalReviewProfile,
  findings: Finding[],
): void {
  const holes = board.footprints.flatMap((footprint) =>
    footprint.pads.flatMap((pad) =>
      pad.type === 'np_thru_hole' && pad.drillMm
        ? [
            {
              reference: footprint.reference,
              x: pad.position.x,
              y: pad.position.y,
              diameter: pad.drillMm,
            },
          ]
        : [],
    ),
  );
  for (const expected of profile.enclosure.mountingHoles) {
    const match = holes.find(
      (hole) =>
        Math.hypot(hole.x - expected.xMm, hole.y - expected.yMm) <= expected.toleranceMm &&
        Math.abs(hole.diameter - expected.diameterMm) <= expected.toleranceMm,
    );
    if (!match)
      findings.push({
        code: 'MECHANICAL_MOUNTING_HOLE_MISMATCH',
        severity: 'error',
        relatedId: expected.id,
        message: `No mounting hole matches ${expected.id} within ${expected.toleranceMm} mm.`,
        limitMm: expected.toleranceMm,
        remediation: 'Align board and enclosure mounting-hole definitions.',
      });
  }
}

function insideClearance(body: Box, enclosure: Box): number {
  return Math.min(
    body.min.x - enclosure.min.x,
    enclosure.max.x - body.max.x,
    body.min.y - enclosure.min.y,
    enclosure.max.y - body.max.y,
    body.min.z - enclosure.min.z,
    enclosure.max.z - body.max.z,
  );
}
function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.min.x <= b.max.x &&
    a.max.x >= b.min.x &&
    a.min.y <= b.max.y &&
    a.max.y >= b.min.y &&
    a.min.z <= b.max.z &&
    a.max.z >= b.min.z
  );
}
function boxClearance(a: Box, b: Box): number {
  const gaps = [
    b.min.x - a.max.x,
    a.min.x - b.max.x,
    b.min.y - a.max.y,
    a.min.y - b.max.y,
    b.min.z - a.max.z,
    a.min.z - b.max.z,
  ];
  const positive = gaps.filter((gap) => gap > 0);
  if (positive.length)
    return Math.hypot(
      Math.max(0, Math.max(b.min.x - a.max.x, a.min.x - b.max.x)),
      Math.max(0, Math.max(b.min.y - a.max.y, a.min.y - b.max.y)),
      Math.max(0, Math.max(b.min.z - a.max.z, a.min.z - b.max.z)),
    );
  return Math.max(...gaps);
}
function format(value: number): string {
  return Number(value.toPrecision(6)).toString();
}
