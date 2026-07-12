import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  routingConstraintDocumentSchema,
  routingRuleSynthesisSchema,
  type BoardReadModel,
  type RoutingConstraintDocument,
  type RoutingRuleSynthesis,
} from '@pcb/contracts';
import type { BoardReaderPort } from '../ports/board-reader-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

type Rule = RoutingConstraintDocument['rules'][number];
type Audit = RoutingRuleSynthesis['effectiveNets'][number]['audit'][number];

export class RoutingRuleService {
  public constructor(
    private readonly boards: BoardReaderPort,
    private readonly documents: StructuredDocumentPort,
  ) {}

  public async synthesize(
    boardPath: string,
    constraintsPath: string,
  ): Promise<RoutingRuleSynthesis> {
    const [board, document] = await Promise.all([
      this.boards.read(boardPath),
      this.load(constraintsPath),
    ]);
    const findings: RoutingRuleSynthesis['findings'] = [];
    const boardNets = board.nets
      .filter((net) => net.id !== 0)
      .map((net) => net.name)
      .sort();
    const metadata = new Map(document.netMetadata.map((item) => [item.net, item]));
    const patterns = new Map<string, RegExp>();
    for (const rule of document.rules) {
      if (rule.selector.netPattern)
        try {
          patterns.set(rule.id, new RegExp(rule.selector.netPattern));
        } catch (error) {
          throw new PcbError(
            'INVALID_REQUEST',
            `Rule ${rule.id} has invalid netPattern: ${rule.selector.netPattern}.`,
            undefined,
            { cause: error },
          );
        }
      for (const net of rule.selector.nets)
        if (!boardNets.includes(net))
          findings.push({
            code: 'ROUTING_NET_NOT_FOUND',
            severity: 'error',
            message: `Rule ${rule.id} references missing net ${net}.`,
            net,
            ruleIds: [rule.id],
            remediation: 'Correct the net selector or update the board connectivity.',
          });
    }

    const effectiveNets = boardNets.map((net) => {
      const matched = document.rules
        .filter((rule) => matches(rule, net, metadata.get(net), patterns.get(rule.id)))
        .sort((left, right) => right.priority - left.priority || left.id.localeCompare(right.id));
      const assignments = matched.flatMap((rule) => flattenRule(rule));
      const constraints: Record<string, unknown> = {};
      const audit: Audit[] = [];
      for (const path of [...new Set(assignments.map((item) => item.path))].sort()) {
        const candidates = assignments.filter((item) => item.path === path);
        const highest = candidates[0]?.rule.priority;
        const winners = candidates.filter((item) => item.rule.priority === highest);
        const distinct = new Set(winners.map((item) => canonical(item.value)));
        if (distinct.size > 1) {
          findings.push({
            code: 'ROUTING_RULE_CONFLICT',
            severity: 'error',
            message: `${net} has conflicting ${path} values at priority ${highest}.`,
            net,
            ruleIds: winners.map((item) => item.rule.id).sort(),
            remediation: 'Change precedence or reconcile equal-priority policy values.',
          });
          for (const winner of winners)
            audit.push(entry(winner.rule, path, 'conflict', winner.value));
          continue;
        }
        const winner = winners[0]!;
        constraints[path] = winner.value;
        audit.push(entry(winner.rule, path, 'selected', winner.value));
        for (const overridden of candidates.filter((item) => item !== winner))
          audit.push(entry(overridden.rule, path, 'overridden', overridden.value));
      }
      validateEffective(net, constraints, matched, document, board, metadata.get(net), findings);
      return {
        net,
        matchedRuleIds: matched.map((rule) => rule.id),
        constraints,
        audit: audit.sort(
          (left, right) =>
            left.path.localeCompare(right.path) ||
            right.priority - left.priority ||
            left.ruleId.localeCompare(right.ruleId),
        ),
      };
    });

    validateDifferentialPairs(effectiveNets, findings);
    const netClasses = buildNetClasses(effectiveNets);
    const kicadRules = renderRules(effectiveNets);
    if (!validateGeneratedRules(kicadRules))
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        'Generated KiCad rules failed deterministic round-trip validation.',
      );
    return routingRuleSynthesisSchema.parse({
      schemaVersion: '1.0',
      documentId: document.id,
      boardSourcePath: board.sourcePath,
      boardSourceHash: board.sourceHash,
      valid: !findings.some((finding) => finding.severity === 'error'),
      effectiveNets,
      netClasses,
      kicadRules,
      findings,
    });
  }

  private async load(path: string): Promise<RoutingConstraintDocument> {
    try {
      return routingConstraintDocumentSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Routing constraint document is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

function matches(
  rule: Rule,
  net: string,
  metadata: RoutingConstraintDocument['netMetadata'][number] | undefined,
  pattern: RegExp | undefined,
): boolean {
  return (
    rule.selector.nets.includes(net) ||
    Boolean(pattern?.test(net)) ||
    Boolean(metadata && rule.selector.signalTypes.includes(metadata.signalType))
  );
}

function flattenRule(rule: Rule): Array<{ path: string; value: unknown; rule: Rule }> {
  const values: Record<string, unknown> = {
    ...(rule.width
      ? {
          'width.minimumMm': rule.width.minimumMm,
          ...(rule.width.preferredMm !== undefined
            ? { 'width.preferredMm': rule.width.preferredMm }
            : {}),
          ...(rule.width.maximumMm !== undefined
            ? { 'width.maximumMm': rule.width.maximumMm }
            : {}),
        }
      : {}),
    ...(rule.clearanceMm !== undefined ? { clearanceMm: rule.clearanceMm } : {}),
    ...(rule.maximumCurrentA !== undefined ? { maximumCurrentA: rule.maximumCurrentA } : {}),
    ...(rule.impedance
      ? {
          'impedance.targetOhms': rule.impedance.targetOhms,
          'impedance.tolerancePercent': rule.impedance.tolerancePercent,
        }
      : {}),
    ...(rule.differentialPair
      ? {
          'differentialPair.partnerNet': rule.differentialPair.partnerNet,
          'differentialPair.targetOhms': rule.differentialPair.targetOhms,
          'differentialPair.tolerancePercent': rule.differentialPair.tolerancePercent,
          'differentialPair.preferredGapMm': rule.differentialPair.preferredGapMm,
          'differentialPair.maximumSkewMm': rule.differentialPair.maximumSkewMm,
        }
      : {}),
    ...(rule.length?.minimumMm !== undefined ? { 'length.minimumMm': rule.length.minimumMm } : {}),
    ...(rule.length?.maximumMm !== undefined ? { 'length.maximumMm': rule.length.maximumMm } : {}),
    ...(rule.viaLimits
      ? {
          'viaLimits.maximumCount': rule.viaLimits.maximumCount,
          'viaLimits.minimumDrillMm': rule.viaLimits.minimumDrillMm,
          'viaLimits.maximumDrillMm': rule.viaLimits.maximumDrillMm,
          'viaLimits.minimumAnnularRingMm': rule.viaLimits.minimumAnnularRingMm,
        }
      : {}),
    ...(rule.topology ? { topology: rule.topology } : {}),
    ...(rule.returnPath
      ? {
          'returnPath.referenceNets': [...rule.returnPath.referenceNets].sort(),
          'returnPath.maximumDiscontinuityMm': rule.returnPath.maximumDiscontinuityMm,
        }
      : {}),
    ...(rule.allowedLayers.length ? { allowedLayers: [...rule.allowedLayers].sort() } : {}),
    ...(rule.forbiddenLayers.length ? { forbiddenLayers: [...rule.forbiddenLayers].sort() } : {}),
  };
  return Object.entries(values).map(([path, value]) => ({ path, value, rule }));
}

function validateEffective(
  net: string,
  constraints: Record<string, unknown>,
  rules: Rule[],
  document: RoutingConstraintDocument,
  board: BoardReadModel,
  metadata: RoutingConstraintDocument['netMetadata'][number] | undefined,
  findings: RoutingRuleSynthesis['findings'],
): void {
  const ids = rules.map((rule) => rule.id);
  const error = (code: string, message: string, remediation: string) =>
    findings.push({ code, severity: 'error', message, net, ruleIds: ids, remediation });
  const minimumWidth = numeric(constraints['width.minimumMm']);
  const maximumWidth = numeric(constraints['width.maximumMm']);
  const preferredWidth = numeric(constraints['width.preferredMm']);
  if (minimumWidth !== undefined && minimumWidth < document.fabrication.minimumTrackWidthMm)
    error(
      'ROUTING_WIDTH_BELOW_FAB',
      `${net} minimum width ${minimumWidth} mm is below fabrication capability ${document.fabrication.minimumTrackWidthMm} mm.`,
      'Increase width or select a compatible fabrication profile.',
    );
  if (minimumWidth !== undefined && maximumWidth !== undefined && minimumWidth > maximumWidth)
    error(
      'ROUTING_WIDTH_IMPOSSIBLE',
      `${net} minimum width exceeds maximum width.`,
      'Reconcile rule precedence and width bounds.',
    );
  if (
    preferredWidth !== undefined &&
    ((minimumWidth !== undefined && preferredWidth < minimumWidth) ||
      (maximumWidth !== undefined && preferredWidth > maximumWidth))
  )
    error(
      'ROUTING_WIDTH_PREFERRED_INVALID',
      `${net} preferred width is outside its allowed range.`,
      'Choose a preferred width inside the effective bounds.',
    );
  const clearance = numeric(constraints['clearanceMm']);
  if (clearance !== undefined && clearance < document.fabrication.minimumClearanceMm)
    error(
      'ROUTING_CLEARANCE_BELOW_FAB',
      `${net} clearance ${clearance} mm is below fabrication capability.`,
      'Increase clearance or select a compatible fabricator.',
    );
  const minDrill = numeric(constraints['viaLimits.minimumDrillMm']);
  const maxDrill = numeric(constraints['viaLimits.maximumDrillMm']);
  if (minDrill !== undefined && minDrill < document.fabrication.minimumViaDrillMm)
    error(
      'ROUTING_VIA_DRILL_BELOW_FAB',
      `${net} minimum via drill is below fabrication capability.`,
      'Increase via drill diameter.',
    );
  if (
    document.fabrication.maximumViaDrillMm !== undefined &&
    maxDrill !== undefined &&
    maxDrill > document.fabrication.maximumViaDrillMm
  )
    error(
      'ROUTING_VIA_DRILL_ABOVE_FAB',
      `${net} maximum via drill exceeds fabrication capability.`,
      'Reduce the via drill or revise the fabrication profile.',
    );
  const annular = numeric(constraints['viaLimits.minimumAnnularRingMm']);
  if (annular !== undefined && annular < document.fabrication.minimumAnnularRingMm)
    error(
      'ROUTING_ANNULAR_RING_BELOW_FAB',
      `${net} annular ring is below fabrication capability.`,
      'Increase the annular ring requirement.',
    );
  const maximumCurrent = numeric(constraints['maximumCurrentA']);
  if (metadata && maximumCurrent !== undefined && metadata.currentA > maximumCurrent)
    error(
      'ROUTING_CURRENT_EXCEEDED',
      `${net} current ${metadata.currentA} A exceeds the effective ${maximumCurrent} A limit.`,
      'Increase conductor capability or reduce the allocated current.',
    );
  const availableLayers = new Set(
    board.layers.filter((layer) => layer.copper).map((layer) => layer.name),
  );
  for (const layer of array(constraints['allowedLayers']))
    if (!availableLayers.has(layer))
      error(
        'ROUTING_LAYER_NOT_FOUND',
        `${net} allows missing copper layer ${layer}.`,
        'Use a copper layer present in the board stack-up.',
      );
  for (const layer of array(constraints['forbiddenLayers']))
    if (!availableLayers.has(layer))
      error(
        'ROUTING_LAYER_NOT_FOUND',
        `${net} forbids missing copper layer ${layer}.`,
        'Correct the layer name in the policy.',
      );
  const allowed = array(constraints['allowedLayers']);
  const forbidden = array(constraints['forbiddenLayers']);
  const overlap = allowed.filter((layer) => forbidden.includes(layer));
  if (overlap.length)
    error(
      'ROUTING_LAYER_SET_IMPOSSIBLE',
      `${net} has layers that are both allowed and forbidden: ${overlap.join(', ')}.`,
      'Reconcile layer restrictions across policy precedence levels.',
    );
  const impedance = numeric(constraints['impedance.targetOhms']);
  const differentialImpedance = numeric(constraints['differentialPair.targetOhms']);
  if (
    impedance !== undefined &&
    differentialImpedance !== undefined &&
    impedance !== differentialImpedance
  )
    error(
      'ROUTING_IMPEDANCE_CONFLICT',
      `${net} has incompatible impedance targets ${impedance} and ${differentialImpedance} ohms.`,
      'Use one consistent impedance target for the differential constraint.',
    );
  const references = array(constraints['returnPath.referenceNets']);
  for (const reference of references)
    if (!board.nets.some((item) => item.name === reference))
      error(
        'ROUTING_RETURN_NET_NOT_FOUND',
        `${net} references missing return net ${reference}.`,
        'Attach return-path intent to a normalized board net.',
      );
}

function validateDifferentialPairs(
  nets: RoutingRuleSynthesis['effectiveNets'],
  findings: RoutingRuleSynthesis['findings'],
): void {
  for (const net of nets) {
    const partner = net.constraints['differentialPair.partnerNet'];
    if (typeof partner !== 'string') continue;
    const peer = nets.find((item) => item.net === partner);
    if (!peer)
      findings.push({
        code: 'ROUTING_DIFF_PARTNER_NOT_FOUND',
        severity: 'error',
        message: `${net.net} references missing differential partner ${partner}.`,
        net: net.net,
        ruleIds: net.matchedRuleIds,
        remediation: 'Use an existing normalized net as the differential partner.',
      });
    else if (peer.constraints['differentialPair.partnerNet'] !== net.net)
      findings.push({
        code: 'ROUTING_DIFF_PAIR_NOT_RECIPROCAL',
        severity: 'error',
        message: `${net.net}/${partner} differential pairing is not reciprocal.`,
        net: net.net,
        ruleIds: [...new Set([...net.matchedRuleIds, ...peer.matchedRuleIds])],
        remediation: 'Define matching partner constraints on both nets.',
      });
  }
}

function buildNetClasses(
  nets: RoutingRuleSynthesis['effectiveNets'],
): RoutingRuleSynthesis['netClasses'] {
  const groups = new Map<string, RoutingRuleSynthesis['netClasses'][number]>();
  for (const net of nets) {
    const relevant = {
      trackWidthMm:
        numeric(net.constraints['width.preferredMm']) ??
        numeric(net.constraints['width.minimumMm']),
      clearanceMm: numeric(net.constraints['clearanceMm']),
      viaDrillMm: numeric(net.constraints['viaLimits.minimumDrillMm']),
      impedanceOhms:
        numeric(net.constraints['impedance.targetOhms']) ??
        numeric(net.constraints['differentialPair.targetOhms']),
    };
    const viaSizeMm =
      relevant.viaDrillMm !== undefined &&
      numeric(net.constraints['viaLimits.minimumAnnularRingMm']) !== undefined
        ? relevant.viaDrillMm + 2 * numeric(net.constraints['viaLimits.minimumAnnularRingMm'])!
        : undefined;
    const values = { ...relevant, viaSizeMm };
    const key = canonical(values);
    const existing = groups.get(key);
    if (existing) existing.nets.push(net.net);
    else
      groups.set(key, {
        name: `NC_${createHash('sha256').update(key).digest('hex').slice(0, 10).toUpperCase()}`,
        nets: [net.net],
        ...defined(values),
      });
  }
  return [...groups.values()]
    .map((group) => ({ ...group, nets: group.nets.sort() }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function renderRules(nets: RoutingRuleSynthesis['effectiveNets']): string {
  const output = ['(version 1)'];
  for (const net of nets) {
    const constraints: string[] = [];
    const widthMin = numeric(net.constraints['width.minimumMm']);
    const widthOpt = numeric(net.constraints['width.preferredMm']);
    const widthMax = numeric(net.constraints['width.maximumMm']);
    if (widthMin !== undefined)
      constraints.push(
        `  (constraint track_width (min ${format(widthMin)}mm)${widthOpt !== undefined ? ` (opt ${format(widthOpt)}mm)` : ''}${widthMax !== undefined ? ` (max ${format(widthMax)}mm)` : ''})`,
      );
    const clearance = numeric(net.constraints['clearanceMm']);
    if (clearance !== undefined)
      constraints.push(`  (constraint clearance (min ${format(clearance)}mm))`);
    const lengthMin = numeric(net.constraints['length.minimumMm']);
    const lengthMax = numeric(net.constraints['length.maximumMm']);
    if (lengthMin !== undefined || lengthMax !== undefined)
      constraints.push(
        `  (constraint length${lengthMin !== undefined ? ` (min ${format(lengthMin)}mm)` : ''}${lengthMax !== undefined ? ` (max ${format(lengthMax)}mm)` : ''})`,
      );
    const skew = numeric(net.constraints['differentialPair.maximumSkewMm']);
    if (skew !== undefined) constraints.push(`  (constraint skew (max ${format(skew)}mm))`);
    const allowedLayers = array(net.constraints['allowedLayers']);
    const forbiddenLayers = array(net.constraints['forbiddenLayers']);
    const layerCondition = allowedLayers.length
      ? ` && (${allowedLayers.map((layer) => `A.Layer == '${escapeCondition(layer)}'`).join(' || ')})`
      : forbiddenLayers.length
        ? ` && !(${forbiddenLayers.map((layer) => `A.Layer == '${escapeCondition(layer)}'`).join(' || ')})`
        : '';
    output.push(
      `(rule "NET_${escapeName(net.net)}"`,
      `  (condition "A.NetName == '${escapeCondition(net.net)}'${layerCondition}")`,
      ...constraints,
      ')',
    );
  }
  return `${output.join('\n')}\n`;
}

export function validateGeneratedRules(value: string): boolean {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (const character of value) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0 && !quoted && value.startsWith('(version 1)\n');
}

function entry(rule: Rule, path: string, action: Audit['action'], value: unknown): Audit {
  return {
    path,
    action,
    ruleId: rule.id,
    sourcePolicyId: rule.sourcePolicyId,
    priority: rule.priority,
    value,
  };
}
function canonical(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
function numeric(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}
function array(value: unknown): string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : [];
}
function defined<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== undefined),
  ) as Partial<T>;
}
function format(value: number): string {
  return Number(value.toPrecision(12)).toString();
}
function escapeName(value: string): string {
  return value.replaceAll('\\', '_').replaceAll('"', '_');
}
function escapeCondition(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
}
