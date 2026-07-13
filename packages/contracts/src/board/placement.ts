import { z } from 'zod';

const finite = z.number().finite();
const coordinate = finite.min(-10_000).max(10_000);
const point = z.object({ x: coordinate, y: coordinate });
const region = z.object({ min: point, max: point });
const componentRole = z.enum([
  'connector',
  'power',
  'high-speed',
  'analog',
  'decoupling',
  'passive',
  'test',
  'general',
]);

export const placementProfileSchema = z
  .object({
    schemaVersion: z.literal('1.0'),
    name: z.string().min(1),
    boardRegion: region,
    gridMm: z.number().min(0.1).max(100),
    limits: z.object({
      edgeClearanceMm: z.number().nonnegative(),
      courtyardClearanceMm: z.number().nonnegative(),
      reworkClearanceMm: z.number().nonnegative(),
      maximumComponentHeightMm: z.number().positive(),
      maximumGroupSpreadMm: z.number().positive(),
    }),
    components: z
      .array(
        z.object({
          reference: z.string().min(1),
          widthMm: z.number().positive().max(1_000),
          depthMm: z.number().positive().max(1_000),
          heightMm: z.number().nonnegative().max(1_000),
          role: componentRole,
          group: z.string().min(1).optional(),
          fixed: z.boolean().default(false),
          requiredRotationDeg: finite.optional(),
          preferredRegion: region.optional(),
          thermalClass: z.enum(['low', 'medium', 'high']).default('low'),
          noiseClass: z.enum(['quiet', 'mixed', 'noisy']).default('mixed'),
        }),
      )
      .min(1)
      .max(100),
    relationships: z
      .array(
        z.object({
          id: z.string().min(1),
          kind: z.enum([
            'decoupling',
            'signal-flow',
            'connector-access',
            'thermal-separation',
            'noise-isolation',
          ]),
          from: z.string().min(1),
          to: z.string().min(1),
          maximumDistanceMm: z.number().positive().optional(),
          minimumDistanceMm: z.number().nonnegative().optional(),
          weight: z.number().positive().default(1),
        }),
      )
      .max(500)
      .default([]),
  })
  .superRefine((profile, context) => {
    if (
      profile.boardRegion.min.x >= profile.boardRegion.max.x ||
      profile.boardRegion.min.y >= profile.boardRegion.max.y
    )
      context.addIssue({ code: 'custom', path: ['boardRegion'], message: 'Invalid board region.' });
    const references = profile.components.map((item) => item.reference);
    const duplicate = references.find((value, index) => references.indexOf(value) !== index);
    if (duplicate)
      context.addIssue({
        code: 'custom',
        path: ['components'],
        message: `Duplicate component ${duplicate}.`,
      });
    const known = new Set(references);
    const width = profile.boardRegion.max.x - profile.boardRegion.min.x;
    const height = profile.boardRegion.max.y - profile.boardRegion.min.y;
    if ((width / profile.gridMm + 1) * (height / profile.gridMm + 1) > 5_000)
      context.addIssue({
        code: 'custom',
        path: ['gridMm'],
        message: 'Placement grid exceeds the 5,000-candidate safety limit.',
      });
    for (const [index, component] of profile.components.entries())
      if (
        component.preferredRegion &&
        (component.preferredRegion.min.x >= component.preferredRegion.max.x ||
          component.preferredRegion.min.y >= component.preferredRegion.max.y ||
          component.preferredRegion.min.x < profile.boardRegion.min.x ||
          component.preferredRegion.min.y < profile.boardRegion.min.y ||
          component.preferredRegion.max.x > profile.boardRegion.max.x ||
          component.preferredRegion.max.y > profile.boardRegion.max.y)
      )
        context.addIssue({
          code: 'custom',
          path: ['components', index, 'preferredRegion'],
          message: 'Preferred region must be valid and contained by the board region.',
        });
    const relationshipIds = profile.relationships.map((item) => item.id);
    const duplicateRelationship = relationshipIds.find(
      (value, index) => relationshipIds.indexOf(value) !== index,
    );
    if (duplicateRelationship)
      context.addIssue({
        code: 'custom',
        path: ['relationships'],
        message: `Duplicate relationship ${duplicateRelationship}.`,
      });
    for (const [index, relationship] of profile.relationships.entries())
      if (!known.has(relationship.from) || !known.has(relationship.to))
        context.addIssue({
          code: 'custom',
          path: ['relationships', index],
          message: 'Relationship endpoints must reference configured components.',
        });
  });

const placementFinding = z.object({
  id: z.string(),
  code: z.string(),
  severity: z.enum(['warning', 'error']),
  references: z.array(z.string()).min(1),
  message: z.string(),
  rationale: z.string(),
  confidence: z.enum(['low', 'medium', 'high']),
  measuredMm: finite.optional(),
  limitMm: finite.optional(),
  measuredDeg: finite.optional(),
  limitDeg: finite.optional(),
  relationshipId: z.string().optional(),
  remediation: z.string(),
});

export const placementAnalysisReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  profile: z.string(),
  sourcePath: z.string(),
  sourceHash: z.string(),
  units: z.literal('mm'),
  assumptions: z.array(z.string()),
  components: z.array(
    z.object({
      reference: z.string(),
      role: componentRole,
      group: z.string().optional(),
      fixed: z.boolean(),
      position: point,
      rotationDeg: finite,
      edgeClearanceMm: finite,
      nearestClearanceMm: finite.nullable(),
      heightMm: z.number().nonnegative(),
      thermalClass: z.enum(['low', 'medium', 'high']),
      noiseClass: z.enum(['quiet', 'mixed', 'noisy']),
    }),
  ),
  relationships: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      from: z.string(),
      to: z.string(),
      distanceMm: finite,
    }),
  ),
  findings: z.array(placementFinding),
  passed: z.boolean(),
});

export const placementProposalSchema = z.object({
  schemaVersion: z.literal('1.0'),
  profile: z.string(),
  sourcePath: z.string(),
  sourceHash: z.string(),
  units: z.literal('mm'),
  approvalRequired: z.literal(true),
  applyAvailable: z.literal(false),
  assumptions: z.array(z.string()),
  moves: z.array(
    z.object({
      reference: z.string(),
      from: point.extend({ rotationDeg: finite }),
      to: point.extend({ rotationDeg: finite }),
      rationale: z.array(z.string()).min(1),
      confidence: z.enum(['low', 'medium', 'high']),
    }),
  ),
  semanticDiff: z.array(
    z.object({
      reference: z.string(),
      fields: z.array(z.enum(['position', 'rotation'])).min(1),
      displacementMm: z.number().nonnegative(),
    }),
  ),
  collisions: z.array(
    z.object({ left: z.string(), right: z.string(), clearanceMm: finite, requiredMm: finite }),
  ),
  findings: z.array(placementFinding),
  readyForApproval: z.boolean(),
  proposalHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});

export type PlacementProfile = z.infer<typeof placementProfileSchema>;
export type PlacementAnalysisReport = z.infer<typeof placementAnalysisReportSchema>;
export type PlacementProposal = z.infer<typeof placementProposalSchema>;
