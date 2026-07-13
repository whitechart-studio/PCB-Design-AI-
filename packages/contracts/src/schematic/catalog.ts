import { z } from 'zod';

const id = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9._:/-]+$/);
const fingerprint = z.string().regex(/^sha256:[a-f0-9]{64}$/);

const sourceLocationSchema = z.object({
  path: z.string().min(1),
  line: z.number().int().positive().optional(),
});

export const symbolCatalogPinSchema = z.object({
  number: z.string().min(1),
  name: z.string(),
  electricalType: z.string().min(1),
  unit: z.number().int().positive().default(1),
  hidden: z.boolean().default(false),
  source: sourceLocationSchema,
});

export const symbolCatalogRecordSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  id,
  libraryId: z.string().min(1),
  name: z.string().min(1),
  sourcePath: z.string().min(1),
  sourceHash: fingerprint,
  aliases: z.array(z.string().min(1)).default([]),
  properties: z.record(z.string(), z.string()).default({}),
  pins: z.array(symbolCatalogPinSchema),
});

export const footprintCatalogPadSchema = z.object({
  number: z.string().min(1),
  type: z.string().min(1),
  shape: z.string().min(1),
  layers: z.array(z.string().min(1)),
  size: z.object({ widthMm: z.number().nonnegative(), heightMm: z.number().nonnegative() }),
  drillMm: z.number().nonnegative().optional(),
  source: sourceLocationSchema,
});

export const footprintCatalogRecordSchema = z.object({
  schemaVersion: z.literal('1.0').default('1.0'),
  id,
  name: z.string().min(1),
  sourcePath: z.string().min(1),
  sourceHash: fingerprint,
  properties: z.record(z.string(), z.string()).default({}),
  pads: z.array(footprintCatalogPadSchema),
});

export const schematicKnowledgeCatalogSchema = z.object({
  schemaVersion: z.literal('1.0'),
  symbols: z.array(symbolCatalogRecordSchema),
  footprints: z.array(footprintCatalogRecordSchema),
});

export const catalogQueryResultSchema = z.object({
  schemaVersion: z.literal('1.0'),
  query: z.string(),
  symbols: z.array(
    z.object({
      id,
      libraryId: z.string(),
      name: z.string(),
      sourcePath: z.string(),
      pinCount: z.number().int().nonnegative(),
      matchedFields: z.array(z.string()),
    }),
  ),
});

export type SymbolCatalogPin = z.infer<typeof symbolCatalogPinSchema>;
export type SymbolCatalogRecord = z.infer<typeof symbolCatalogRecordSchema>;
export type FootprintCatalogPad = z.infer<typeof footprintCatalogPadSchema>;
export type FootprintCatalogRecord = z.infer<typeof footprintCatalogRecordSchema>;
export type SchematicKnowledgeCatalog = z.infer<typeof schematicKnowledgeCatalogSchema>;
export type CatalogQueryResult = z.infer<typeof catalogQueryResultSchema>;
