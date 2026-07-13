import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { CheckFailurePolicy, CheckFinding, CheckReport } from '@pcb/contracts';
import { PcbError } from '@pcb/core';

const itemSchema = z
  .object({
    description: z.string(),
    pos: z.object({ x: z.number(), y: z.number() }).optional(),
    uuid: z.string().optional(),
    layer: z.string().optional(),
  })
  .passthrough();
const violationSchema = z
  .object({
    description: z.string(),
    items: z.array(itemSchema).default([]),
    severity: z.enum(['error', 'warning', 'ignore', 'excluded']),
    type: z.string(),
    excluded: z.boolean().optional(),
    rule: z.string().optional(),
  })
  .passthrough();
const reportSchema = z
  .object({
    $schema: z.string(),
    coordinate_units: z.literal('mm'),
    date: z.string(),
    kicad_version: z.string(),
    source: z.string(),
    sheets: z
      .array(
        z.object({ path: z.string(), uuid_path: z.string(), violations: z.array(violationSchema) }),
      )
      .default([]),
    violations: z.array(violationSchema).default([]),
    unconnected_items: z.array(violationSchema).default([]),
  })
  .passthrough();

const remediation: Record<string, string> = {
  power_pin_not_driven: 'Connect a power-output source or add a justified power flag.',
  label_dangling: 'Connect the label to a wire or remove the unused label.',
  pin_not_connected: 'Connect the pin or place an explicit no-connect marker.',
  pin_to_pin: 'Review the electrical pin types and correct the connection or symbol metadata.',
};

export function parseKicadCheckReport(
  kind: 'erc' | 'drc',
  source: string,
  raw: string,
  failOn: CheckFailurePolicy = 'error',
): CheckReport {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new PcbError(
      'ENGINEERING_VALIDATION_FAILED',
      'KiCad produced malformed JSON.',
      undefined,
      { cause: error },
    );
  }
  const parsed = reportSchema.safeParse(json);
  if (!parsed.success)
    throw new PcbError(
      'ENGINEERING_VALIDATION_FAILED',
      'KiCad report does not match the supported v1 JSON schema.',
      parsed.error.message,
    );
  const sheetFindings = parsed.data.sheets.flatMap((sheet) =>
    sheet.violations.map((violation) => normalizeViolation(violation, sheet.path, sheet.uuid_path)),
  );
  const rootFindings = [...parsed.data.violations, ...parsed.data.unconnected_items].map(
    (violation) => normalizeViolation(violation, '/', '/'),
  );
  const findings: CheckFinding[] = [...sheetFindings, ...rootFindings];
  const count = (severity: CheckFinding['severity']) =>
    findings.filter((finding) => finding.severity === severity && !finding.excluded).length;
  return {
    kind,
    source,
    passed:
      failOn === 'never' ||
      (count('error') === 0 && (failOn !== 'warning' || count('warning') === 0)),
    findings,
    counts: {
      total: findings.length,
      error: count('error'),
      warning: count('warning'),
      info: count('info'),
      excluded: findings.filter((finding) => finding.excluded).length,
    },
    provenance: {
      schema: parsed.data.$schema,
      kicadVersion: parsed.data.kicad_version,
      coordinateUnits: 'mm',
      reportSource: parsed.data.source,
      reportHash: `sha256:${createHash('sha256').update(raw).digest('hex')}`,
      parserVersion: '1.0',
    },
    generatedAt: new Date(parsed.data.date.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')).toISOString(),
  };
}

function normalizeViolation(
  violation: z.infer<typeof violationSchema>,
  sheetPath: string,
  identityPath: string,
): CheckFinding {
  const excluded =
    violation.excluded === true ||
    violation.severity === 'excluded' ||
    violation.severity === 'ignore';
  const severity: CheckFinding['severity'] = excluded
    ? 'info'
    : violation.severity === 'error'
      ? 'error'
      : 'warning';
  const identity = [
    identityPath,
    violation.type,
    ...violation.items.map((item) => item.uuid ?? item.description),
  ].join('|');
  const layers = [
    ...new Set(violation.items.flatMap((item) => (item.layer ? [item.layer] : []))),
  ].sort();
  return {
    id: `finding:${createHash('sha256').update(identity).digest('hex').slice(0, 20)}`,
    code: `KICAD_${violation.type.toUpperCase()}`,
    severity,
    message: violation.description,
    rule: violation.rule ?? violation.type,
    category: category(violation.type),
    ...(layers.length ? { layers } : {}),
    sheetPath,
    excluded,
    objects: violation.items.map((item) => ({
      description: item.description,
      ...(item.layer ? { layer: item.layer } : {}),
      ...(item.uuid ? { uuid: item.uuid } : {}),
      ...(item.pos ? { position: { ...item.pos, unit: 'mm' as const } } : {}),
    })),
    remediation: remediation[violation.type] ?? 'Review the cited KiCad rule and affected objects.',
  };
}

function category(type: string): CheckFinding['category'] {
  const normalized = type.toLowerCase();
  if (/courtyard|silk|paste|mask|assembly|footprint/.test(normalized)) return 'assembly';
  if (/edge|outline|hole|dimension/.test(normalized)) return 'mechanical';
  if (/clearance|track|via|drill|annular|copper/.test(normalized)) return 'fabrication';
  return 'electrical';
}
