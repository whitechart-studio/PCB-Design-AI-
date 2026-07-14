import { z } from 'zod';

const id = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9._:/-]+$/);
const fingerprint = z.string().regex(/^sha256:[a-f0-9]{64}$/);

export const bundleTrustStateSchema = z.enum([
  'imported',
  'parsed',
  'reviewed',
  'production-approved',
  'deprecated',
  'revoked',
]);

export const bundleSourceSchema = z.object({
  id,
  kind: z.enum([
    'datasheet',
    'application-note',
    'reference-design',
    'evm-guide',
    'symbol-library',
    'footprint-library',
    'pattern-library',
    'rule-library',
    'other',
  ]),
  title: z.string().min(1),
  version: z.string().min(1),
  publisher: z.string().min(1).optional(),
  documentId: z.string().min(1).optional(),
  url: z.string().url().optional(),
  localPath: z.string().min(1).optional(),
  retrievedAt: z.iso.datetime({ offset: true }).optional(),
  license: z.string().min(1),
  access: z.enum(['public', 'restricted', 'proprietary', 'internal']),
  checksum: fingerprint.optional(),
  trustState: bundleTrustStateSchema.default('imported'),
});

export const bundleComponentSummarySchema = z.object({
  id,
  name: z.string().min(1),
  manufacturer: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  sourceIds: z.array(id).default([]),
  trustState: bundleTrustStateSchema.default('imported'),
  maturity: z
    .enum(['symbol-only', 'pin-roles', 'support-circuits', 'equation-aware', 'layout-aware'])
    .default('symbol-only'),
  pinRoles: z.record(z.string(), z.array(z.string().min(1))).default({}),
  supportCircuits: z
    .array(
      z.object({
        kind: z.string().min(1),
        sourceIds: z.array(id).min(1),
        requiredPinRoles: z.array(z.string().min(1)).default([]),
        optionalPinRoles: z.array(z.string().min(1)).default([]),
      }),
    )
    .default([]),
  layoutCautions: z
    .array(
      z.object({
        objectRole: z.string().min(1),
        severity: z.enum(['info', 'warning', 'error']).default('warning'),
        message: z.string().min(1),
        sourceIds: z.array(id).min(1),
      }),
    )
    .default([]),
});

export const bundlePatternSummarySchema = z.object({
  id,
  name: z.string().min(1),
  category: z.string().min(1),
  sourceIds: z.array(id).default([]),
  trustState: bundleTrustStateSchema.default('imported'),
  requiredSymbols: z
    .array(
      z.object({
        role: z.string().min(1),
        category: z.string().min(1).optional(),
        symbolIds: z.array(id).default([]),
        requiredPinRoles: z.array(z.string().min(1)).default([]),
        sourceIds: z.array(id).default([]),
      }),
    )
    .default([]),
  requiredNets: z
    .array(
      z.object({
        role: z.string().min(1),
        name: z.string().min(1).optional(),
        required: z.boolean().default(true),
        sourceIds: z.array(id).default([]),
      }),
    )
    .default([]),
  generatedComponents: z
    .array(
      z.object({
        role: z.string().min(1),
        kind: z.string().min(1),
        value: z.string().min(1).optional(),
        count: z.number().int().positive().default(1),
        sourceIds: z.array(id).default([]),
      }),
    )
    .default([]),
  placementHints: z
    .array(
      z.object({
        objectRole: z.string().min(1),
        severity: z.enum(['info', 'warning', 'error']).default('warning'),
        message: z.string().min(1),
        sourceIds: z.array(id).min(1),
      }),
    )
    .default([]),
  validationRules: z
    .array(
      z.object({
        id,
        kind: z.string().min(1),
        severity: z.enum(['info', 'warning', 'error']).default('warning'),
        message: z.string().min(1),
        sourceIds: z.array(id).min(1),
      }),
    )
    .default([]),
  drawingHints: z
    .object({
      sheetName: z.string().min(1).optional(),
      title: z.string().min(1).optional(),
      blockOrder: z.array(z.string().min(1)).default([]),
      alignRepeatedChannels: z.boolean().default(false),
    })
    .optional(),
});

export const knowledgeBundleManifestSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  id,
  name: z.string().min(1),
  version: z.string().min(1),
  vendor: z.string().min(1).optional(),
  description: z.string().min(1),
  domains: z.array(z.string().min(1)).min(1),
  trustState: bundleTrustStateSchema.default('imported'),
  createdAt: z.iso.datetime({ offset: true }).optional(),
  sources: z.array(bundleSourceSchema).default([]),
  components: z.array(bundleComponentSummarySchema).default([]),
  patterns: z.array(bundlePatternSummarySchema).default([]),
  rules: z
    .array(
      z.object({
        id,
        name: z.string().min(1),
        kind: z.string().min(1),
        sourceIds: z.array(id).default([]),
        trustState: bundleTrustStateSchema.default('imported'),
      }),
    )
    .default([]),
  changelog: z
    .array(
      z.object({
        version: z.string().min(1),
        date: z.iso.datetime({ offset: true }).optional(),
        summary: z.string().min(1),
        breaking: z.boolean().default(false),
        sourceIds: z.array(id).default([]),
      }),
    )
    .default([]),
});

export const installedKnowledgeBundleSchema = knowledgeBundleManifestSchema.extend({
  installedAt: z.iso.datetime({ offset: true }),
  manifestHash: fingerprint,
});

export const knowledgeBundleRegistrySchema = z.object({
  schemaVersion: z.literal('1.0'),
  bundles: z.array(installedKnowledgeBundleSchema),
});

export const knowledgeBundleLockfileSchema = z.object({
  schemaVersion: z.literal('1.0'),
  lockedAt: z.iso.datetime({ offset: true }),
  bundles: z.array(
    z.object({
      id,
      name: z.string().min(1),
      version: z.string().min(1),
      manifestHash: fingerprint,
      trustState: bundleTrustStateSchema,
      domains: z.array(z.string().min(1)),
    }),
  ),
});

export const bundleChangeItemSchema = z.object({
  id,
  status: z.enum(['added', 'removed', 'changed']),
  breaking: z.boolean(),
  beforeHash: fingerprint.optional(),
  afterHash: fingerprint.optional(),
  summary: z.string().min(1),
});

export const bundleDiffReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  oldBundle: z.object({ id, version: z.string().min(1), manifestHash: fingerprint.optional() }),
  newBundle: z.object({ id, version: z.string().min(1), manifestHash: fingerprint.optional() }),
  breaking: z.boolean(),
  changes: z.object({
    sources: z.array(bundleChangeItemSchema),
    components: z.array(bundleChangeItemSchema),
    patterns: z.array(bundleChangeItemSchema),
    rules: z.array(bundleChangeItemSchema),
  }),
  findings: z.array(
    z.object({
      code: id,
      severity: z.enum(['info', 'warning', 'error']),
      message: z.string().min(1),
      remediation: z.string().min(1),
    }),
  ),
});

export const bundleUpdateReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  approved: z.boolean(),
  installed: z.boolean(),
  diff: bundleDiffReportSchema,
  installedBundle: installedKnowledgeBundleSchema.optional(),
});

export const bundleImpactReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  bundle: z.object({ id, version: z.string().min(1), manifestHash: fingerprint.optional() }),
  projectPath: z.string().min(1).optional(),
  affectedComponentIds: z.array(id),
  affectedPatternIds: z.array(id),
  affectedSourceIds: z.array(id),
  affectedIntentIds: z.array(id),
  findings: z.array(
    z.object({
      code: id,
      severity: z.enum(['info', 'warning', 'error']),
      message: z.string().min(1),
      remediation: z.string().min(1),
    }),
  ),
});

export const bundleSourceCitationReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  bundle: z.object({ id, version: z.string().min(1), manifestHash: fingerprint.optional() }),
  sources: z.array(
    bundleSourceSchema.extend({
      contentAddressed: z.boolean(),
      citedBy: z.object({
        components: z.array(id),
        patterns: z.array(id),
        rules: z.array(id),
      }),
    }),
  ),
});

export const bundlePatternInspectionReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  bundle: z.object({ id, version: z.string().min(1), manifestHash: fingerprint.optional() }),
  pattern: bundlePatternSummarySchema,
  citationCoverage: z.object({
    citedSourceIds: z.array(id),
    missingSourceIds: z.array(id),
  }),
  findings: z.array(
    z.object({
      code: id,
      severity: z.enum(['info', 'warning', 'error']),
      message: z.string().min(1),
      remediation: z.string().min(1),
    }),
  ),
});

export type BundleTrustState = z.infer<typeof bundleTrustStateSchema>;
export type BundleSource = z.infer<typeof bundleSourceSchema>;
export type BundleComponentSummary = z.infer<typeof bundleComponentSummarySchema>;
export type BundlePatternSummary = z.infer<typeof bundlePatternSummarySchema>;
export type KnowledgeBundleManifest = z.infer<typeof knowledgeBundleManifestSchema>;
export type InstalledKnowledgeBundle = z.infer<typeof installedKnowledgeBundleSchema>;
export type KnowledgeBundleRegistry = z.infer<typeof knowledgeBundleRegistrySchema>;
export type KnowledgeBundleLockfile = z.infer<typeof knowledgeBundleLockfileSchema>;
export type BundleChangeItem = z.infer<typeof bundleChangeItemSchema>;
export type BundleDiffReport = z.infer<typeof bundleDiffReportSchema>;
export type BundleUpdateReport = z.infer<typeof bundleUpdateReportSchema>;
export type BundleImpactReport = z.infer<typeof bundleImpactReportSchema>;
export type BundleSourceCitationReport = z.infer<typeof bundleSourceCitationReportSchema>;
export type BundlePatternInspectionReport = z.infer<typeof bundlePatternInspectionReportSchema>;
