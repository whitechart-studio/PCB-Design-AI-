import { z } from 'zod';
import { schematicIntentFindingSchema, schematicWriteResultSchema } from './intent.js';
import { generatedSchematicValidationManifestSchema } from './generated-validation.js';

const fingerprint = z.string().regex(/^sha256:[a-f0-9]{64}$/);

export const schematicExportArtifactSchema = z.object({
  kind: z.enum(['pdf', 'svg', 'png']),
  path: z.string().min(1),
  fingerprint,
  bytes: z.number().int().positive(),
  page: z.number().int().positive().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  pathCount: z.number().int().nonnegative().optional(),
  textCount: z.number().int().nonnegative().optional(),
  unreadableTextCount: z.number().int().nonnegative().optional(),
});

export const schematicExportEvidenceSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string().min(1),
  kicadVersion: z.string().min(1),
  artifacts: z.array(schematicExportArtifactSchema).min(3),
});

export const schematicVisualQaFindingSchema = z.object({
  code: z.string().min(1),
  severity: z.enum(['warning', 'error']),
  message: z.string().min(1),
  artifactPath: z.string().min(1).optional(),
  remediation: z.string().min(1),
});

export const schematicVisualQaReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string().min(1),
  sourceHash: fingerprint,
  kicadVersion: z.string().min(1),
  valid: z.boolean(),
  metrics: z.object({
    sheetCount: z.number().int().positive(),
    pdfCount: z.number().int().positive(),
    svgCount: z.number().int().positive(),
    pngCount: z.number().int().positive(),
    blankArtifactCount: z.number().int().nonnegative(),
    diagonalWireCount: z.number().int().nonnegative(),
    unreadableTextCount: z.number().int().nonnegative(),
    overlapCount: z.number().int().nonnegative(),
    symbolLabelOverlapCount: z.number().int().nonnegative(),
    junctionCount: z.number().int().nonnegative(),
    sheetBounds: z.array(
      z.object({
        page: z.number().int().positive(),
        width: z.number().positive(),
        height: z.number().positive(),
        unit: z.literal('mm'),
      }),
    ),
  }),
  artifacts: z.array(schematicExportArtifactSchema).min(3),
  findings: z.array(schematicVisualQaFindingSchema),
});

export const schematicReferenceReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  sourcePath: z.string().min(1),
  sourceHash: fingerprint,
  provenance: z.object({
    source: z.string().min(1),
    license: z.string().min(1),
    importedAt: z.string().datetime(),
  }),
  kicadVersion: z.string().min(1),
  drawingSheet: z
    .object({
      paper: z.string().min(1).optional(),
      title: z.string().min(1).optional(),
      revision: z.string().min(1).optional(),
      date: z.string().min(1).optional(),
      company: z.string().min(1).optional(),
      comments: z.array(z.string().min(1)),
    })
    .optional(),
  counts: z.object({
    sheets: z.number().int().positive(),
    symbols: z.number().int().nonnegative(),
    wires: z.number().int().nonnegative(),
    labels: z.number().int().nonnegative(),
    junctions: z.number().int().nonnegative(),
    nets: z.number().int().nonnegative(),
  }),
  layout: z.object({
    orthogonalWireCount: z.number().int().nonnegative(),
    diagonalWireCount: z.number().int().nonnegative(),
    alignedColumns: z.array(z.number()),
    alignedRows: z.array(z.number()),
    repeatedChannels: z.array(
      z.object({
        stem: z.string().min(1),
        members: z.array(z.string().min(1)).min(2),
      }),
    ),
  }),
  functionalBlocks: z.array(
    z.object({
      id: z.string().min(1),
      label: z.string().min(1),
      references: z.array(z.string().min(1)).min(1),
    }),
  ),
  netNames: z.array(z.string().min(1)),
  unsupportedConstructs: z.array(z.string().min(1)),
  findings: z.array(schematicIntentFindingSchema),
});

export const professionalSchematicCompileManifestSchema = z.object({
  schemaVersion: z.literal('1.0'),
  valid: z.boolean(),
  manifestPath: z.string().min(1),
  manifestFingerprint: fingerprint,
  write: schematicWriteResultSchema,
  visualQa: schematicVisualQaReportSchema,
  validation: generatedSchematicValidationManifestSchema,
});

export type SchematicExportArtifact = z.infer<typeof schematicExportArtifactSchema>;
export type SchematicExportEvidence = z.infer<typeof schematicExportEvidenceSchema>;
export type SchematicVisualQaReport = z.infer<typeof schematicVisualQaReportSchema>;
export type SchematicReferenceReport = z.infer<typeof schematicReferenceReportSchema>;
export type ProfessionalSchematicCompileManifest = z.infer<
  typeof professionalSchematicCompileManifestSchema
>;
