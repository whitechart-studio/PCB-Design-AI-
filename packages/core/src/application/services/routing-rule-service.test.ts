import { describe, expect, it } from 'vitest';
import type { BoardReadModel, RoutingConstraintDocument } from '@pcb/contracts';
import { PcbError } from '../../domain/errors.js';
import { RoutingRuleService, validateGeneratedRules } from './routing-rule-service.js';

const board: BoardReadModel = {
  schemaVersion: '1.0',
  sourcePath: 'board.kicad_pcb',
  sourceHash: `sha256:${'a'.repeat(64)}`,
  kicadVersion: '20250101',
  thicknessMm: 1.6,
  layers: [
    { id: 0, name: 'F.Cu', type: 'signal', copper: true },
    { id: 4, name: 'In1.Cu', type: 'power', copper: true },
    { id: 6, name: 'In2.Cu', type: 'power', copper: true },
    { id: 2, name: 'B.Cu', type: 'signal', copper: true },
  ],
  nets: [
    { id: 0, name: '' },
    { id: 1, name: 'GND' },
    { id: 2, name: 'USB_D+' },
    { id: 3, name: 'USB_D-' },
    { id: 4, name: 'CLK' },
  ],
  footprints: [],
  tracks: [],
  vias: [],
  groups: [],
  dimensions: [],
  zones: [],
  graphics: [],
  rules: { netClasses: [] },
  stackup: { finish: null, layers: [] },
  diagnostics: [],
};

const document: RoutingConstraintDocument = {
  schemaVersion: '1.0',
  id: 'routing.production',
  fabrication: {
    minimumTrackWidthMm: 0.1,
    minimumClearanceMm: 0.1,
    minimumViaDrillMm: 0.2,
    minimumAnnularRingMm: 0.1,
    maximumViaDrillMm: 0.8,
  },
  netMetadata: [
    { net: 'GND', signalType: 'ground', voltageV: 0, currentA: 1 },
    { net: 'USB_D+', signalType: 'differential', voltageV: 3.3, currentA: 0.01 },
    { net: 'USB_D-', signalType: 'differential', voltageV: 3.3, currentA: 0.01 },
  ],
  rules: [
    {
      id: 'base.diff',
      sourcePolicyId: 'org.base',
      priority: 100,
      selector: { nets: [], netPattern: '^USB_D[+-]$', signalTypes: [] },
      width: { minimumMm: 0.15, preferredMm: 0.2, maximumMm: 0.3 },
      clearanceMm: 0.15,
      impedance: { targetOhms: 90, tolerancePercent: 10 },
      length: { maximumMm: 80 },
      viaLimits: {
        maximumCount: 2,
        minimumDrillMm: 0.25,
        maximumDrillMm: 0.5,
        minimumAnnularRingMm: 0.1,
      },
      topology: 'point-to-point',
      returnPath: { referenceNets: ['GND'], maximumDiscontinuityMm: 2 },
      allowedLayers: ['F.Cu', 'B.Cu'],
      forbiddenLayers: [],
      rationale: 'Controlled USB routing baseline.',
    },
    {
      id: 'usb.plus',
      sourcePolicyId: 'product.usb',
      priority: 200,
      selector: { nets: ['USB_D+'], signalTypes: [] },
      width: { minimumMm: 0.15, preferredMm: 0.22, maximumMm: 0.3 },
      differentialPair: {
        partnerNet: 'USB_D-',
        targetOhms: 90,
        tolerancePercent: 10,
        preferredGapMm: 0.15,
        maximumSkewMm: 0.25,
      },
      allowedLayers: [],
      forbiddenLayers: [],
      rationale: 'Bind positive differential partner.',
    },
    {
      id: 'usb.minus',
      sourcePolicyId: 'product.usb',
      priority: 200,
      selector: { nets: ['USB_D-'], signalTypes: [] },
      differentialPair: {
        partnerNet: 'USB_D+',
        targetOhms: 90,
        tolerancePercent: 10,
        preferredGapMm: 0.15,
        maximumSkewMm: 0.25,
      },
      allowedLayers: [],
      forbiddenLayers: [],
      rationale: 'Bind negative differential partner.',
    },
  ],
};

function service(value: unknown = document) {
  return new RoutingRuleService(
    { read: () => Promise.resolve(board) },
    { load: () => Promise.resolve(value) },
  );
}

describe('RoutingRuleService', () => {
  it('resolves precedence and emits deterministic KiCad-compatible rules', async () => {
    const first = await service().synthesize('board.kicad_pcb', 'rules.yaml');
    const second = await service().synthesize('board.kicad_pcb', 'rules.yaml');
    expect(first).toEqual(second);
    expect(first.valid).toBe(true);
    expect(first.netClasses.length).toBeGreaterThan(1);
    expect(first.kicadRules).toContain("A.Layer == 'F.Cu'");
    expect(validateGeneratedRules(first.kicadRules)).toBe(true);
    const plus = first.effectiveNets.find((net) => net.net === 'USB_D+');
    expect(plus?.constraints['width.preferredMm']).toBe(0.22);
    expect(plus?.audit).toContainEqual(
      expect.objectContaining({
        path: 'width.preferredMm',
        action: 'overridden',
        ruleId: 'base.diff',
      }),
    );
  });

  it('fails safely on equal-priority conflicts', async () => {
    const conflict = structuredClone(document);
    conflict.rules.push({
      ...conflict.rules[1]!,
      id: 'usb.plus.conflict',
      width: { minimumMm: 0.15, preferredMm: 0.24, maximumMm: 0.3 },
    });
    const result = await service(conflict).synthesize('board.kicad_pcb', 'rules.yaml');
    expect(result.valid).toBe(false);
    expect(result.findings).toContainEqual(
      expect.objectContaining({ code: 'ROUTING_RULE_CONFLICT', net: 'USB_D+' }),
    );
  });

  it('reports missing nets and impossible cross-policy combinations', async () => {
    const invalid = structuredClone(document);
    invalid.rules.push({
      ...invalid.rules[1]!,
      id: 'bad.layers',
      priority: 300,
      selector: { nets: ['CLK', 'MISSING'], signalTypes: [] },
      width: { minimumMm: 0.35, preferredMm: 0.35, maximumMm: 0.4 },
      impedance: { targetOhms: 50, tolerancePercent: 10 },
      differentialPair: {
        partnerNet: 'MISSING',
        targetOhms: 90,
        tolerancePercent: 10,
        preferredGapMm: 0.1,
        maximumSkewMm: 0.1,
      },
      allowedLayers: ['F.Cu'],
      forbiddenLayers: [],
    });
    invalid.rules.push({
      id: 'bad.forbidden',
      sourcePolicyId: 'product.usb',
      priority: 300,
      selector: { nets: ['CLK'], signalTypes: [] },
      forbiddenLayers: ['F.Cu'],
      allowedLayers: [],
      rationale: 'Prevent clock routing on outer copper.',
    });
    const result = await service(invalid).synthesize('board.kicad_pcb', 'rules.yaml');
    expect(result.valid).toBe(false);
    expect(result.findings.map((finding) => finding.code)).toEqual(
      expect.arrayContaining([
        'ROUTING_NET_NOT_FOUND',
        'ROUTING_LAYER_SET_IMPOSSIBLE',
        'ROUTING_IMPEDANCE_CONFLICT',
        'ROUTING_DIFF_PARTNER_NOT_FOUND',
      ]),
    );
  });

  it('rejects malformed documents and regular expressions', async () => {
    await expect(
      service({ schemaVersion: '1.0' }).synthesize('board', 'rules'),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    const invalidPattern = structuredClone(document);
    invalidPattern.rules[0]!.selector.netPattern = '[';
    await expect(service(invalidPattern).synthesize('board', 'rules')).rejects.toBeInstanceOf(
      PcbError,
    );
  });

  it('rejects malformed generated rule syntax', () => {
    expect(validateGeneratedRules('(version 1)\n(rule "open"')).toBe(false);
    expect(validateGeneratedRules(')')).toBe(false);
  });
});
