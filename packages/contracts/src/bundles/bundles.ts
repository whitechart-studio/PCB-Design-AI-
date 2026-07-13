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
  url: z.string().url().optional(),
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

export type BundleTrustState = z.infer<typeof bundleTrustStateSchema>;
export type BundleSource = z.infer<typeof bundleSourceSchema>;
export type BundleComponentSummary = z.infer<typeof bundleComponentSummarySchema>;
export type BundlePatternSummary = z.infer<typeof bundlePatternSummarySchema>;
export type KnowledgeBundleManifest = z.infer<typeof knowledgeBundleManifestSchema>;
export type InstalledKnowledgeBundle = z.infer<typeof installedKnowledgeBundleSchema>;
export type KnowledgeBundleRegistry = z.infer<typeof knowledgeBundleRegistrySchema>;
export type KnowledgeBundleLockfile = z.infer<typeof knowledgeBundleLockfileSchema>;
