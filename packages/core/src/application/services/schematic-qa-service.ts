import { createHash } from 'node:crypto';
import { extname, resolve } from 'node:path';
import {
  schematicIntentSchema,
  schematicQaAnalysisReportSchema,
  schematicQaProposalReportSchema,
  schematicQaRepairPlanSchema,
  schematicQaRepairResultSchema,
  type BundleComponentSummary,
  type BundlePatternInspectionReport,
  type BundlePatternSummary,
  type InstalledKnowledgeBundle,
  type SchematicIntent,
  type SchematicIntentFinding,
  type SchematicQaAnalysisReport,
  type SchematicQaFinding,
  type SchematicQaPinConnection,
  type SchematicQaProposal,
  type SchematicQaProposalOperation,
  type SchematicQaProposalReport,
  type SchematicQaRepairPlan,
  type SchematicQaRepairResult,
  type SchematicQaRepairSummary,
} from '@pcb/contracts';
import type { ExclusiveAssetWriterPort } from '../ports/asset-writer-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';
import type { BundleService } from './bundle-service.js';
import { parseSchematicIntent, validateSchematicIntent } from './schematic-intent-service.js';

export type SchematicQaOptions = {
  bundleRef?: string;
  patternId?: string;
};

export type SchematicQaRepairOptions = SchematicQaOptions & {
  outputPath: string;
  proposalIds: string[];
};

export type SchematicQaRepairApproval = {
  planHash: string;
  approvedBy: string;
};

type Component = SchematicIntent['components'][number];
type Pin = Component['pins'][number];
type Net = SchematicIntent['nets'][number];
type Connection = SchematicIntent['connections'][number];
type RequiredSymbol = BundlePatternSummary['requiredSymbols'][number];
type RequiredNet = BundlePatternSummary['requiredNets'][number];
type GeneratedComponent = BundlePatternSummary['generatedComponents'][number];

type Endpoint = {
  component: Component;
  pin: Pin;
  net: Net;
  connection: Connection;
};

type Graph = {
  componentById: Map<string, Component>;
  netById: Map<string, Net>;
  endpointNetIds: Map<string, string>;
  endpointsByNetId: Map<string, Endpoint[]>;
  findings: SchematicQaFinding[];
};

type LoadedBundlePattern = {
  inspection?: BundlePatternInspectionReport;
  bundle?: InstalledKnowledgeBundle;
  findings: SchematicQaFinding[];
};

type Evaluation = {
  analysis: SchematicQaAnalysisReport;
  proposals: SchematicQaProposal[];
};

type PreparedRepair = {
  plan: SchematicQaRepairPlan;
  intent: SchematicIntent;
  content: string;
};

const pinRoleToNetRole = new Map<string, string>([
  ['battery', 'battery'],
  ['bootstrap', 'bootstrap'],
  ['charge-current-program', 'program'],
  ['control-input', 'control-input'],
  ['enable', 'enable'],
  ['feedback', 'feedback'],
  ['gate', 'gate'],
  ['ground', 'ground'],
  ['high-side-output', 'high-gate'],
  ['high-side-source', 'switch-node'],
  ['input-supply', 'input-rail'],
  ['input-supply-positive', 'positive-supply'],
  ['input-supply-negative', 'negative-supply'],
  ['low-side-output', 'low-gate'],
  ['output', 'output'],
  ['output-supply', 'output-supply'],
  ['power', 'power'],
  ['pwm-input', 'control-input'],
  ['switch', 'switch-node'],
  ['vin', 'bus-input'],
]);

const fallbackPinRoleAliases = new Map<string, string[]>([
  ['battery', ['BAT', 'VBAT']],
  ['bootstrap', ['BST', 'BOOT', 'HB']],
  ['charge-current-program', ['PROG']],
  ['drain', ['D', 'DRAIN']],
  ['enable', ['EN', 'ENABLE', 'HI/EN']],
  ['feedback', ['FB', 'VFB']],
  ['gate', ['G', 'GATE']],
  ['ground', ['GND', 'PGND', 'VSS', 'VSSA']],
  ['high-side-output', ['HO', 'HDRV', 'GH']],
  ['high-side-source', ['HS', 'SW', 'PH']],
  ['input-supply', ['VIN', 'VDD', 'VCC']],
  ['input-supply-negative', ['VEE', 'VNEG', 'V-']],
  ['input-supply-positive', ['VCC', 'V+', 'VPOS']],
  ['low-side-output', ['LO', 'LDRV', 'GL']],
  ['output', ['OUT', 'VOUT', 'AOUT', 'BOUT']],
  ['output-supply', ['OVCC', 'VLOGIC']],
  ['positive-input', ['IN+', 'AIN+', 'BIN+']],
  ['negative-input', ['IN-', 'AIN-', 'BIN-']],
  ['power', ['VDD', 'VCC', 'VBAT', 'VIN', 'VDDA']],
  ['pwm-input', ['PWM', 'HI', 'LI', 'IN', 'HIN', 'LIN']],
  ['source', ['S', 'SOURCE']],
  ['switch', ['SW', 'PH', 'LX']],
  ['vin', ['VIN', 'VDD', 'VCC']],
]);

const passiveKinds = ['capacitor', 'resistor', 'inductor', 'diode'] as const;

export class SchematicQaService {
  public constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly bundleService?: BundleService,
    private readonly writer?: ExclusiveAssetWriterPort,
  ) {}

  public async analyze(
    intentPath: string,
    options: SchematicQaOptions = {},
  ): Promise<SchematicQaAnalysisReport> {
    return (await this.evaluate(intentPath, options)).analysis;
  }

  public async propose(
    intentPath: string,
    options: SchematicQaOptions = {},
  ): Promise<SchematicQaProposalReport> {
    const { analysis, proposals } = await this.evaluate(intentPath, options);
    return schematicQaProposalReportSchema.parse({
      schemaVersion: '1.0',
      intentId: analysis.intentId,
      status:
        proposals.length > 0
          ? 'proposals-ready'
          : analysis.status === 'blocked'
            ? 'blocked'
            : 'no-change',
      findings: analysis.findings,
      proposals,
    });
  }

  public async previewRepairs(
    intentPath: string,
    options: SchematicQaRepairOptions,
  ): Promise<SchematicQaRepairPlan> {
    return (await this.prepareRepairs(intentPath, options)).plan;
  }

  public async applyRepairs(
    intentPath: string,
    options: SchematicQaRepairOptions,
    approval: SchematicQaRepairApproval,
  ): Promise<SchematicQaRepairResult> {
    if (!approval.approvedBy.trim())
      throw new PcbError('INVALID_REQUEST', 'approvedBy is required for schematic QA repair.');
    if (!this.writer)
      throw new PcbError(
        'CAPABILITY_UNAVAILABLE',
        'Schematic QA repair output is unavailable because no asset writer is configured.',
      );
    const prepared = await this.prepareRepairs(intentPath, options);
    if (prepared.plan.status === 'blocked')
      throw new PcbError(
        'ENGINEERING_VALIDATION_FAILED',
        'Schematic QA repair plan is blocked.',
        'Resolve the plan blockers and preview the repair again before approval.',
      );
    if (approval.planHash !== prepared.plan.planHash)
      throw new PcbError(
        'INVALID_REQUEST',
        'Approval does not match the current schematic QA repair plan.',
        'Preview again and approve the exact returned planHash.',
      );

    await this.writer.writeTextExclusive(prepared.plan.outputPath, prepared.content);
    const auditBase = {
      intentId: prepared.plan.intentId,
      ...(prepared.plan.bundle ? { bundle: prepared.plan.bundle } : {}),
      ...(prepared.plan.patternId ? { patternId: prepared.plan.patternId } : {}),
      outputPath: prepared.plan.outputPath,
      selectedProposalIds: prepared.plan.selectedProposalIds,
      inputHash: prepared.plan.inputHash,
      outputHash: prepared.plan.proposedHash,
      planHash: prepared.plan.planHash,
      approvedBy: approval.approvedBy.trim(),
      qa: prepared.plan.qa,
    };
    return schematicQaRepairResultSchema.parse({
      schemaVersion: '1.0',
      ...auditBase,
      status: 'written',
      auditHash: digest(auditBase),
    });
  }

  private async prepareRepairs(
    intentPath: string,
    options: SchematicQaRepairOptions,
  ): Promise<PreparedRepair> {
    validateRepairRequest(intentPath, options);
    const intent = await this.loadIntent(intentPath);
    const before = await this.evaluateIntent(intent, options);
    const selected = selectProposals(before.proposals, options.proposalIds);
    const operations = uniqueRepairOperations(selected.flatMap((item) => item.operations));
    const repaired = schematicIntentSchema.parse(structuredClone(intent));
    const blockers = applyRepairOperations(repaired, operations);
    const after = await this.evaluateIntent(repaired, options);
    const qa = repairSummary(before.analysis, after.analysis);
    blockers.push(...repairOutcomeBlockers(selected, before.analysis, after.analysis));
    const sortedBlockers = sortFindings(blockers);
    const selectedProposalIds = selected.map((item) => item.id);
    const inputHash = digest(intent);
    const content = `${JSON.stringify(repaired, null, 2)}\n`;
    const proposedHash = digestText(content);
    const base = {
      schemaVersion: '1.0' as const,
      intentId: intent.id,
      status: sortedBlockers.some((item) => item.severity === 'error')
        ? ('blocked' as const)
        : ('ready' as const),
      ...(before.analysis.bundle ? { bundle: before.analysis.bundle } : {}),
      ...(before.analysis.patternId ? { patternId: before.analysis.patternId } : {}),
      outputPath: options.outputPath,
      selectedProposalIds,
      operations,
      inputHash,
      proposedHash,
      approvalRequired: true as const,
      qa,
      blockers: sortedBlockers,
    };
    return {
      plan: schematicQaRepairPlanSchema.parse({
        ...base,
        planHash: digest(base),
      }),
      intent: repaired,
      content,
    };
  }

  private async evaluate(intentPath: string, options: SchematicQaOptions): Promise<Evaluation> {
    return await this.evaluateIntent(await this.loadIntent(intentPath), options);
  }

  private async loadIntent(intentPath: string): Promise<SchematicIntent> {
    return parseSchematicIntent(await this.documents.load(intentPath));
  }

  private async evaluateIntent(
    intent: SchematicIntent,
    options: SchematicQaOptions,
  ): Promise<Evaluation> {
    const intentFindings = validateSchematicIntent(intent).map(intentFinding);
    const loaded = await this.loadBundlePattern(options);
    const graph = buildGraph(intent);
    const summaries = componentSummaries(intent, loaded.bundle);
    const findings = [...intentFindings, ...loaded.findings, ...graph.findings];
    const proposals: SchematicQaProposal[] = [];

    if (loaded.inspection)
      applyBundlePatternRules({
        intent,
        graph,
        summaries,
        pattern: loaded.inspection.pattern,
        findings,
        proposals,
      });

    applyElectricalRules({ intent, graph, summaries, findings });
    applyLmg1210Rules({ intent, graph, summaries, findings, proposals });

    const pinConnections = pinConnectionReport(intent, graph, summaries);
    const sortedFindings = sortFindings(findings);
    const sortedProposals = sortProposals(proposals);
    const status = sortedFindings.some((item) => item.severity === 'error')
      ? 'blocked'
      : sortedFindings.some((item) => item.severity === 'warning')
        ? 'needs-review'
        : 'passed';

    return {
      analysis: schematicQaAnalysisReportSchema.parse({
        schemaVersion: '1.0',
        intentId: intent.id,
        status,
        ...(loaded.inspection
          ? {
              bundle: {
                id: loaded.inspection.bundle.id,
                version: loaded.inspection.bundle.version,
              },
              patternId: loaded.inspection.pattern.id,
            }
          : {}),
        checks: {
          intentValid: !intentFindings.some((item) => item.severity === 'error'),
          bundlePatternLoaded: !!loaded.inspection,
          requiredSymbolRoles: loaded.inspection?.pattern.requiredSymbols.length ?? 0,
          requiredPinRoles:
            loaded.inspection?.pattern.requiredSymbols.reduce(
              (count, symbol) => count + symbol.requiredPinRoles.length,
              0,
            ) ?? 0,
          analyzedPinConnections: pinConnections.length,
          proposalCount: sortedProposals.length,
        },
        pinConnections,
        findings: sortedFindings,
      }),
      proposals: sortedProposals,
    };
  }

  private async loadBundlePattern(options: SchematicQaOptions): Promise<LoadedBundlePattern> {
    const findings: SchematicQaFinding[] = [];
    if (!!options.bundleRef !== !!options.patternId) {
      findings.push(
        finding({
          code: 'SCH_QA_BUNDLE_PATTERN_INCOMPLETE',
          severity: 'warning',
          category: 'bundle-rule',
          confidence: 1,
          message:
            'Schematic QA received only one of --bundle or --pattern, so bundle rules were not loaded.',
          remediation: 'Pass both --bundle and --pattern to enable citation-backed pattern checks.',
        }),
      );
      return { findings };
    }
    if (!options.bundleRef || !options.patternId) return { findings };
    if (!this.bundleService) {
      findings.push(
        finding({
          code: 'SCH_QA_BUNDLE_SERVICE_UNAVAILABLE',
          severity: 'warning',
          category: 'bundle-rule',
          confidence: 1,
          message: 'Schematic QA was created without a bundle service.',
          remediation: 'Wire BundleService into this caller to enable manufacturer pattern checks.',
        }),
      );
      return { findings };
    }

    const inspection = await this.bundleService.inspectPattern(
      options.bundleRef,
      options.patternId,
    );
    findings.push(
      ...inspection.findings.map((item) =>
        finding({
          code: item.code,
          severity: item.severity,
          category: 'bundle-rule',
          confidence: 1,
          sourceIds: inspection.pattern.sourceIds,
          message: item.message,
          remediation: item.remediation,
        }),
      ),
    );
    const registry = await this.bundleService.list();
    const bundle = registry.bundles.find(
      (candidate) =>
        candidate.id === inspection.bundle.id && candidate.version === inspection.bundle.version,
    );
    if (!bundle)
      findings.push(
        finding({
          code: 'SCH_QA_BUNDLE_COMPONENTS_UNAVAILABLE',
          severity: 'warning',
          category: 'bundle-rule',
          confidence: 1,
          sourceIds: inspection.pattern.sourceIds,
          message: `Bundle ${inspection.bundle.id}@${inspection.bundle.version} components were not available for pin-role inference.`,
          remediation:
            'Reinstall the bundle or inspect the installed registry before running schematic QA.',
        }),
      );
    return { inspection, ...(bundle ? { bundle } : {}), findings };
  }
}

function applyBundlePatternRules(input: {
  intent: SchematicIntent;
  graph: Graph;
  summaries: Map<string, BundleComponentSummary>;
  pattern: BundlePatternSummary;
  findings: SchematicQaFinding[];
  proposals: SchematicQaProposal[];
}): void {
  for (const requiredNet of input.pattern.requiredNets.filter((item) => item.required)) {
    if (!findNetForRequired(input.intent, requiredNet))
      input.findings.push(
        finding({
          code: 'SCH_QA_REQUIRED_NET_MISSING',
          severity: 'error',
          category: 'connectivity',
          confidence: 0.95,
          objectIds: [requiredNet.role],
          sourceIds: requiredNet.sourceIds,
          message: `Required ${requiredNet.role} net${requiredNet.name ? ` (${requiredNet.name})` : ''} is missing from the schematic intent.`,
          remediation:
            'Add the required net declared by the manufacturer pattern before writing KiCad files.',
        }),
      );
  }

  for (const requiredSymbol of input.pattern.requiredSymbols) {
    const matches = matchingComponents(input.intent, requiredSymbol, input.summaries);
    if (matches.length === 0) {
      input.findings.push(
        finding({
          code: 'SCH_QA_REQUIRED_SYMBOL_MISSING',
          severity: 'error',
          category: 'bundle-rule',
          confidence: 0.95,
          objectIds: [requiredSymbol.role],
          sourceIds: requiredSymbol.sourceIds,
          message: `Required ${requiredSymbol.role} component is missing from the schematic intent.`,
          remediation:
            'Add a component matching the bundle symbol role or correct the component role metadata.',
        }),
      );
      continue;
    }

    for (const component of matches)
      for (const requiredRole of requiredSymbol.requiredPinRoles) {
        const pins = pinsByRole(component, requiredRole, input.summaries.get(component.id));
        if (pins.length === 0) {
          input.findings.push(
            finding({
              code: 'SCH_QA_REQUIRED_PIN_ROLE_MISSING',
              severity: 'error',
              category: 'pin-role',
              confidence: 0.95,
              objectIds: [component.id],
              sourceIds: requiredSymbol.sourceIds,
              message: `${component.reference} does not expose required pin role ${requiredRole}.`,
              remediation:
                'Correct the component pin-role intelligence or choose a symbol whose pin roles match the pattern.',
            }),
          );
          continue;
        }
        for (const pin of pins) {
          const net = netForEndpoint(input.graph, component.id, pin.number);
          if (net) continue;
          const expectedNet = expectedNetForPinRole(input.intent, input.pattern, requiredRole);
          input.findings.push(
            finding({
              code: 'SCH_QA_REQUIRED_PIN_ROLE_UNCONNECTED',
              severity: 'error',
              category: 'connectivity',
              confidence: 0.95,
              objectIds: [component.id],
              sourceIds: requiredSymbol.sourceIds,
              message: `${component.reference}.${pin.name ?? pin.number} (${requiredRole}) is not connected.`,
              remediation: expectedNet
                ? `Connect ${component.reference}.${pin.name ?? pin.number} to ${expectedNet.name}.`
                : 'Connect the required pin role to the net declared by the pattern.',
            }),
          );
          if (expectedNet)
            input.proposals.push(
              proposal({
                id: `proposal:${slug(component.id)}:${slug(pin.number)}:${slug(expectedNet.id)}`,
                findingCode: 'SCH_QA_REQUIRED_PIN_ROLE_UNCONNECTED',
                confidence: 0.9,
                summary: `Connect ${component.reference}.${pin.name ?? pin.number} to ${expectedNet.name}.`,
                rationale:
                  'The manufacturer pattern declares this pin role as required, and the matching net already exists in the schematic intent.',
                operations: [
                  {
                    kind: 'connect-pin',
                    componentId: component.id,
                    reference: component.reference,
                    pinNumber: pin.number,
                    pinName: pin.name ?? pin.number,
                    netId: expectedNet.id,
                    netName: expectedNet.name,
                  },
                ],
              }),
            );
        }
      }
  }

  for (const generated of input.pattern.generatedComponents)
    applyGeneratedComponentRule(generated, input.intent, input.findings);
}

function applyGeneratedComponentRule(
  generated: GeneratedComponent,
  intent: SchematicIntent,
  findings: SchematicQaFinding[],
): void {
  const matchedCount = intent.components.filter((component) =>
    componentMatchesGenerated(component, generated),
  ).length;
  if (matchedCount >= generated.count) return;
  findings.push(
    finding({
      code: 'SCH_QA_SUPPORT_COMPONENT_MISSING',
      severity: 'warning',
      category: 'support-circuit',
      confidence: 0.8,
      objectIds: [generated.role],
      sourceIds: generated.sourceIds,
      message: `Pattern expects ${generated.count} ${generated.role} support component(s), but ${matchedCount} were identified.`,
      remediation:
        'Add the generated support component or annotate an existing component with the expected role.',
    }),
  );
}

function applyElectricalRules(input: {
  intent: SchematicIntent;
  graph: Graph;
  summaries: Map<string, BundleComponentSummary>;
  findings: SchematicQaFinding[];
}): void {
  for (const component of input.intent.components)
    for (const pin of component.pins)
      if (pin.noConnect && netForEndpoint(input.graph, component.id, pin.number))
        input.findings.push(
          finding({
            code: 'SCH_QA_NO_CONNECT_PIN_ATTACHED',
            severity: 'error',
            category: 'connectivity',
            confidence: 1,
            objectIds: [component.id],
            message: `${component.reference}.${pin.name ?? pin.number} is marked no-connect but appears on a net.`,
            remediation: 'Remove the connection endpoint or clear the noConnect flag.',
          }),
        );

  for (const [netId, endpoints] of input.graph.endpointsByNetId) {
    const net = input.graph.netById.get(netId);
    if (!net) continue;
    const roles = endpoints.map(({ component, pin }) =>
      normalizeRole(inferPinRole(pin, input.summaries.get(component.id)) ?? ''),
    );
    const hasGround = net.domain === 'ground' || roles.some((role) => role === 'ground');
    const hasPower =
      net.domain === 'power' ||
      roles.some((role) =>
        ['power', 'vin', 'input-supply', 'input-supply-positive', 'output-supply'].includes(role),
      );
    if (hasGround && hasPower)
      input.findings.push(
        finding({
          code: 'SCH_QA_POWER_GROUND_COLLISION',
          severity: 'error',
          category: 'electrical-type',
          confidence: 0.9,
          objectIds: [net.id],
          message: `${net.name} contains both power and ground-role pins.`,
          remediation: 'Separate power and ground domains or correct the pin-role annotations.',
        }),
      );

    const outputEndpoints = endpoints.filter(({ component, pin }) => {
      const role = normalizeRole(inferPinRole(pin, input.summaries.get(component.id)) ?? '');
      return isOutputElectricalType(pin.electricalType) || role.endsWith('output');
    });
    if (outputEndpoints.length > 1)
      input.findings.push(
        finding({
          code: 'SCH_QA_OUTPUT_OUTPUT_CONFLICT',
          severity: 'warning',
          category: 'electrical-type',
          confidence: 0.75,
          objectIds: [net.id],
          message: `${net.name} connects multiple output-role pins: ${outputEndpoints
            .map(({ component, pin }) => `${component.reference}.${pin.name ?? pin.number}`)
            .join(', ')}.`,
          remediation:
            'Verify this is an intentional wired output topology or add an isolating/passive network.',
        }),
      );
  }
}

function applyLmg1210Rules(input: {
  intent: SchematicIntent;
  graph: Graph;
  summaries: Map<string, BundleComponentSummary>;
  findings: SchematicQaFinding[];
  proposals: SchematicQaProposal[];
}): void {
  const drivers = input.intent.components.filter((component) =>
    isLmg1210(component, input.summaries.get(component.id)),
  );
  for (const driver of drivers) {
    const summary = input.summaries.get(driver.id);
    const bootstrapPins = pinsByRole(driver, 'bootstrap', summary);
    const highSideSourcePins = pinsByRole(driver, 'high-side-source', summary);
    const highSideOutputPins = pinsByRole(driver, 'high-side-output', summary);
    const lowSideOutputPins = pinsByRole(driver, 'low-side-output', summary);
    const hsNet = firstConnectedNet(input.graph, driver, highSideSourcePins);
    const bootstrapNet = firstConnectedNet(
      input.graph,
      driver,
      bootstrapPins.filter(
        (pin) => netForEndpoint(input.graph, driver.id, pin.number)?.id !== hsNet?.id,
      ),
    );
    const highGateNet = firstConnectedNet(input.graph, driver, highSideOutputPins);
    const lowGateNet = firstConnectedNet(input.graph, driver, lowSideOutputPins);

    if (
      bootstrapNet &&
      hsNet &&
      !hasTwoPinComponentBetween(input.graph, 'capacitor', bootstrapNet.id, hsNet.id)
    ) {
      const operations = bootstrapProposalOperations(
        input.intent,
        input.graph,
        bootstrapNet,
        hsNet,
      );
      input.findings.push(
        finding({
          code: 'SCH_QA_LMG1210_BOOTSTRAP_CAP_MISSING',
          severity: 'error',
          category: 'support-circuit',
          confidence: 0.95,
          objectIds: [driver.id, bootstrapNet.id, hsNet.id],
          sourceIds: summary?.sourceIds ?? [],
          message: `${driver.reference} bootstrap supply does not have a capacitor between ${bootstrapNet.name} and ${hsNet.name}.`,
          remediation:
            'Connect a bootstrap capacitor between the LMG1210 bootstrap supply node and the high-side source/switch node.',
        }),
      );
      input.proposals.push(
        proposal({
          id: `proposal:${slug(driver.id)}:bootstrap-cap`,
          findingCode: 'SCH_QA_LMG1210_BOOTSTRAP_CAP_MISSING',
          confidence: operations[0]?.kind === 'connect-pin' ? 0.88 : 0.82,
          summary: `Repair ${driver.reference} bootstrap capacitor between ${bootstrapNet.name} and ${hsNet.name}.`,
          rationale:
            'LMG1210 half-bridge operation requires a local bootstrap capacitor referenced to the high-side source node; the existing intent does not show that connection.',
          operations,
        }),
      );
    }

    if (highGateNet && lowGateNet && highGateNet.id === lowGateNet.id)
      input.findings.push(
        finding({
          code: 'SCH_QA_LMG1210_GATE_OUTPUTS_SHORTED',
          severity: 'error',
          category: 'connectivity',
          confidence: 0.98,
          objectIds: [driver.id, highGateNet.id],
          sourceIds: summary?.sourceIds ?? [],
          message: `${driver.reference} HO and LO outputs are tied to ${highGateNet.name}.`,
          remediation:
            'Separate high-side and low-side gate-drive nets before enabling PCB generation.',
        }),
      );

    if (highGateNet && !hasGateResistorPath(input.graph, highGateNet.id, 'high-side-switch'))
      input.findings.push(
        finding({
          code: 'SCH_QA_LMG1210_HIGH_GATE_PATH_MISSING',
          severity: 'warning',
          category: 'support-circuit',
          confidence: 0.75,
          objectIds: [driver.id, highGateNet.id],
          sourceIds: summary?.sourceIds ?? [],
          message: `${driver.reference} HO net does not show a resistor-mediated high-side FET gate path.`,
          remediation:
            'Add or annotate the high-side gate resistor path between HO and the high-side FET gate.',
        }),
      );

    if (lowGateNet && !hasGateResistorPath(input.graph, lowGateNet.id, 'low-side-switch'))
      input.findings.push(
        finding({
          code: 'SCH_QA_LMG1210_LOW_GATE_PATH_MISSING',
          severity: 'warning',
          category: 'support-circuit',
          confidence: 0.75,
          objectIds: [driver.id, lowGateNet.id],
          sourceIds: summary?.sourceIds ?? [],
          message: `${driver.reference} LO net does not show a resistor-mediated low-side FET gate path.`,
          remediation:
            'Add or annotate the low-side gate resistor path between LO and the low-side FET gate.',
        }),
      );

    if (hsNet && fetSwitchNodeEndpointCount(input.graph, hsNet.id) < 2)
      input.findings.push(
        finding({
          code: 'SCH_QA_LMG1210_SWITCH_NODE_INCOMPLETE',
          severity: 'warning',
          category: 'connectivity',
          confidence: 0.7,
          objectIds: [driver.id, hsNet.id],
          sourceIds: summary?.sourceIds ?? [],
          message: `${driver.reference} switch node ${hsNet.name} is not tied to an identifiable high-side/low-side FET pair.`,
          remediation:
            'Connect the HS/switch node to the half-bridge FET source/drain junction and output filter.',
        }),
      );
  }
}

function buildGraph(intent: SchematicIntent): Graph {
  const componentById = new Map(intent.components.map((component) => [component.id, component]));
  const netById = new Map(intent.nets.map((net) => [net.id, net]));
  const endpointNetIds = new Map<string, string>();
  const endpointsByNetId = new Map<string, Endpoint[]>();
  const findings: SchematicQaFinding[] = [];

  for (const connection of intent.connections) {
    const net = netById.get(connection.netId);
    if (!net) continue;
    for (const endpoint of connection.endpoints) {
      const component = componentById.get(endpoint.componentId);
      const pin = component?.pins.find((candidate) => candidate.number === endpoint.pinNumber);
      if (!component || !pin) continue;
      const key = endpointKey(component.id, pin.number);
      const previousNetId = endpointNetIds.get(key);
      if (previousNetId && previousNetId !== net.id)
        findings.push(
          finding({
            code: 'SCH_QA_PIN_MULTIPLE_NETS',
            severity: 'error',
            category: 'connectivity',
            confidence: 1,
            objectIds: [component.id, previousNetId, net.id],
            message: `${component.reference}.${pin.name ?? pin.number} is attached to multiple nets (${previousNetId}, ${net.id}).`,
            remediation:
              'A pin can belong to exactly one electrical net; split the connection or correct the endpoint list.',
          }),
        );
      endpointNetIds.set(key, net.id);
      const endpoints = endpointsByNetId.get(net.id) ?? [];
      endpoints.push({ component, pin, net, connection });
      endpointsByNetId.set(net.id, endpoints);
    }
  }

  return { componentById, netById, endpointNetIds, endpointsByNetId, findings };
}

function pinConnectionReport(
  intent: SchematicIntent,
  graph: Graph,
  summaries: Map<string, BundleComponentSummary>,
): SchematicQaPinConnection[] {
  const rows: SchematicQaPinConnection[] = [];
  for (const component of intent.components)
    for (const pin of component.pins) {
      const role = inferPinRole(pin, summaries.get(component.id));
      const net = netForEndpoint(graph, component.id, pin.number);
      rows.push({
        componentId: component.id,
        reference: component.reference,
        pinNumber: pin.number,
        pinName: pin.name ?? pin.number,
        ...(role ? { role } : {}),
        ...(net ? { netId: net.id, netName: net.name } : {}),
        confidence: net ? (role ? 0.95 : 0.8) : role ? 0.55 : 0.35,
      });
    }
  return rows.sort((left, right) =>
    `${left.reference}:${left.pinNumber}`.localeCompare(`${right.reference}:${right.pinNumber}`),
  );
}

function componentSummaries(
  intent: SchematicIntent,
  bundle: InstalledKnowledgeBundle | undefined,
): Map<string, BundleComponentSummary> {
  const byComponent = new Map<string, BundleComponentSummary>();
  if (!bundle) return byComponent;
  for (const component of intent.components) {
    const summary = resolveComponentSummary(component, bundle.components);
    if (summary) byComponent.set(component.id, summary);
  }
  return byComponent;
}

function resolveComponentSummary(
  component: Component,
  summaries: BundleComponentSummary[],
): BundleComponentSummary | undefined {
  const exactIds = [
    component.componentId,
    component.fields['BundleComponentId'],
    component.fields['ComponentId'],
    component.fields['ManufacturerComponentId'],
    component.symbol.assetId,
  ].filter((item): item is string => !!item);
  const exact = summaries.find((summary) => exactIds.includes(summary.id));
  if (exact) return exact;
  const haystack = compact(
    [
      component.value,
      component.id,
      component.reference,
      component.fields['KiCadSymbol'],
      component.fields['ManufacturerPartNumber'],
      component.symbol.assetId,
    ]
      .filter((item): item is string => !!item)
      .join(' '),
  );
  return summaries.find((summary) => {
    const aliases = [summary.id, summary.name, summary.category].filter(
      (item): item is string => !!item,
    );
    return aliases.some((alias) => haystack.includes(compact(alias)));
  });
}

function matchingComponents(
  intent: SchematicIntent,
  required: RequiredSymbol,
  summaries: Map<string, BundleComponentSummary>,
): Component[] {
  const symbolIds = new Set(required.symbolIds);
  const exactMatches = intent.components.filter((component) => {
    const summary = summaries.get(component.id);
    const ids = [
      component.id,
      component.componentId,
      component.fields['BundleComponentId'],
      component.fields['ComponentId'],
      component.symbol.assetId,
      summary?.id,
    ].filter((item): item is string => !!item);
    return ids.some((id) => symbolIds.has(id));
  });
  if (exactMatches.length > 0) return uniqueComponents(exactMatches);

  return uniqueComponents(
    intent.components.filter((component) => {
      const summary = summaries.get(component.id);
      const componentRole = component.fields['Role'] ?? component.fields['PatternRole'];
      if (componentRole && roleMatches(componentRole, required.role)) return true;
      if (
        required.category &&
        summary?.category &&
        roleMatches(summary.category, required.category)
      )
        return true;
      const haystack = compact(
        [
          component.value,
          component.symbol.assetId,
          component.fields['KiCadSymbol'],
          summary?.name,
          summary?.category,
        ]
          .filter((item): item is string => !!item)
          .join(' '),
      );
      return [required.role, required.category]
        .filter((item): item is string => !!item)
        .some((item) => haystack.includes(compact(item)));
    }),
  );
}

function uniqueComponents(components: Component[]): Component[] {
  const seen = new Set<string>();
  return components.filter((component) => {
    if (seen.has(component.id)) return false;
    seen.add(component.id);
    return true;
  });
}

function componentMatchesGenerated(component: Component, generated: GeneratedComponent): boolean {
  const role = component.fields['Role'] ?? component.fields['PatternRole'];
  if (role && roleMatches(role, generated.role)) return true;
  const kind = component.fields['Kind'] ?? component.fields['ComponentKind'];
  if (kind && roleMatches(kind, generated.kind)) return true;
  const haystack = compact(
    [component.reference, component.value, component.symbol.assetId, role, kind]
      .filter((item): item is string => !!item)
      .join(' '),
  );
  if (compact(generated.role) && haystack.includes(compact(generated.role))) return true;
  return passiveKinds.some(
    (passive) => roleMatches(generated.kind, passive) && isPassive(component, passive),
  );
}

function findNetForRequired(intent: SchematicIntent, requiredNet: RequiredNet): Net | undefined {
  const expected = [requiredNet.name, requiredNet.role].filter((item): item is string => !!item);
  return intent.nets.find((net) =>
    expected.some(
      (item) => compact(net.name) === compact(item) || compact(net.id).includes(compact(item)),
    ),
  );
}

function expectedNetForPinRole(
  intent: SchematicIntent,
  pattern: BundlePatternSummary,
  pinRole: string,
): Net | undefined {
  const normalizedRole = normalizeRole(pinRole);
  const netRole = pinRoleToNetRole.get(normalizedRole) ?? normalizedRole;
  const requiredNet = pattern.requiredNets.find(
    (item) => roleMatches(item.role, netRole) || roleMatches(item.role, normalizedRole),
  );
  if (requiredNet) return findNetForRequired(intent, requiredNet);
  if (normalizedRole === 'ground')
    return intent.nets.find((net) => net.domain === 'ground' || compact(net.name) === 'gnd');
  if (['vin', 'input-supply', 'power'].includes(normalizedRole))
    return intent.nets.find(
      (net) =>
        net.domain === 'power' &&
        ['vin', 'vcc', 'vdd'].some((name) => compact(net.name).includes(name)),
    );
  return undefined;
}

function pinsByRole(
  component: Component,
  requiredRole: string,
  summary: BundleComponentSummary | undefined,
): Pin[] {
  return component.pins.filter((pin) => pinMatchesRole(pin, requiredRole, summary));
}

function pinMatchesRole(
  pin: Pin,
  requiredRole: string,
  summary: BundleComponentSummary | undefined,
): boolean {
  const inferred = inferPinRole(pin, summary);
  if (inferred && roleMatches(inferred, requiredRole)) return true;
  const aliases = roleAliases(requiredRole, summary);
  const pinNames = [pin.name, pin.number].filter((item): item is string => !!item).map(compact);
  return aliases.some((alias) => pinNames.includes(compact(alias)));
}

function inferPinRole(pin: Pin, summary: BundleComponentSummary | undefined): string | undefined {
  if (pin.role) return normalizeRole(pin.role);
  const pinNames = [pin.name, pin.number].filter((item): item is string => !!item).map(compact);
  if (summary)
    for (const [role, aliases] of Object.entries(summary.pinRoles).sort(([left], [right]) =>
      left.localeCompare(right),
    ))
      if (aliases.some((alias) => pinNames.includes(compact(alias)))) return normalizeRole(role);
  for (const [role, aliases] of [...fallbackPinRoleAliases].sort(([left], [right]) =>
    left.localeCompare(right),
  ))
    if (aliases.some((alias) => pinNames.includes(compact(alias)))) return normalizeRole(role);
  return undefined;
}

function roleAliases(role: string, summary: BundleComponentSummary | undefined): string[] {
  const normalizedRole = normalizeRole(role);
  const fromSummary = summary?.pinRoles[normalizedRole] ?? summary?.pinRoles[role] ?? [];
  return [...fromSummary, ...(fallbackPinRoleAliases.get(normalizedRole) ?? []), role];
}

function firstConnectedNet(graph: Graph, component: Component, pins: Pin[]): Net | undefined {
  for (const pin of pins) {
    const net = netForEndpoint(graph, component.id, pin.number);
    if (net) return net;
  }
  return undefined;
}

function netForEndpoint(graph: Graph, componentId: string, pinNumber: string): Net | undefined {
  const netId = graph.endpointNetIds.get(endpointKey(componentId, pinNumber));
  return netId ? graph.netById.get(netId) : undefined;
}

function hasTwoPinComponentBetween(
  graph: Graph,
  kind: 'capacitor' | 'resistor' | 'inductor' | 'diode',
  leftNetId: string,
  rightNetId: string,
): boolean {
  const candidates = new Set([
    ...(graph.endpointsByNetId.get(leftNetId) ?? []),
    ...(graph.endpointsByNetId.get(rightNetId) ?? []),
  ]);
  for (const endpoint of candidates) {
    if (!isPassive(endpoint.component, kind)) continue;
    const connectedNets = endpoint.component.pins
      .map((pin) => netForEndpoint(graph, endpoint.component.id, pin.number)?.id)
      .filter((item): item is string => !!item);
    if (
      connectedNets.length === 2 &&
      connectedNets.includes(leftNetId) &&
      connectedNets.includes(rightNetId)
    )
      return true;
  }
  return false;
}

function bootstrapProposalOperations(
  intent: SchematicIntent,
  graph: Graph,
  bootstrapNet: Net,
  highSideSourceNet: Net,
): SchematicQaProposalOperation[] {
  const candidate = intent.components.find((component) => {
    if (!isPassive(component, 'capacitor')) return false;
    const role = component.fields['Role'] ?? '';
    const connectedNets = component.pins
      .map((pin) => netForEndpoint(graph, component.id, pin.number)?.id)
      .filter((item): item is string => !!item);
    return (
      roleMatches(role, 'bootstrap-capacitor') ||
      connectedNets.includes(bootstrapNet.id) ||
      connectedNets.includes(highSideSourceNet.id)
    );
  });
  if (!candidate)
    return [
      {
        kind: 'add-support-component',
        role: 'bootstrap-capacitor',
        componentKind: 'capacitor',
        value: '470nF',
        connectBetweenNetIds: [bootstrapNet.id, highSideSourceNet.id],
      },
    ];

  const sortedPins = [...candidate.pins].sort((left, right) =>
    left.number.localeCompare(right.number, undefined, { numeric: true }),
  );
  const first = sortedPins[0];
  const second = sortedPins[1];
  if (!first || !second)
    return [
      {
        kind: 'add-support-component',
        role: 'bootstrap-capacitor',
        componentKind: 'capacitor',
        value: candidate.value || '470nF',
        connectBetweenNetIds: [bootstrapNet.id, highSideSourceNet.id],
      },
    ];

  const firstNet = netForEndpoint(graph, candidate.id, first.number);
  const secondNet = netForEndpoint(graph, candidate.id, second.number);
  const assignments =
    firstNet?.id === bootstrapNet.id || secondNet?.id === highSideSourceNet.id
      ? [
          { pin: first, net: bootstrapNet },
          { pin: second, net: highSideSourceNet },
        ]
      : [
          { pin: first, net: highSideSourceNet },
          { pin: second, net: bootstrapNet },
        ];
  return assignments
    .filter(({ pin, net }) => netForEndpoint(graph, candidate.id, pin.number)?.id !== net.id)
    .map(({ pin, net }) => ({
      kind: 'connect-pin' as const,
      componentId: candidate.id,
      reference: candidate.reference,
      pinNumber: pin.number,
      pinName: pin.name ?? pin.number,
      netId: net.id,
      netName: net.name,
    }));
}

function hasGateResistorPath(
  graph: Graph,
  driverOutputNetId: string,
  switchRole: 'high-side-switch' | 'low-side-switch',
): boolean {
  for (const endpoint of graph.endpointsByNetId.get(driverOutputNetId) ?? []) {
    if (!isPassive(endpoint.component, 'resistor')) continue;
    const otherNetIds = endpoint.component.pins
      .map((pin) => netForEndpoint(graph, endpoint.component.id, pin.number)?.id)
      .filter((netId): netId is string => !!netId && netId !== driverOutputNetId);
    if (
      otherNetIds.some((netId) =>
        (graph.endpointsByNetId.get(netId) ?? []).some(({ component, pin }) =>
          isFetGate(component, pin, switchRole),
        ),
      )
    )
      return true;
  }
  return false;
}

function fetSwitchNodeEndpointCount(graph: Graph, netId: string): number {
  return (graph.endpointsByNetId.get(netId) ?? []).filter(({ component, pin }) => {
    if (!isFet(component)) return false;
    const role = normalizeRole(pin.role ?? inferPinRole(pin, undefined) ?? '');
    const pinName = compact(pin.name ?? pin.number);
    return ['drain', 'source'].includes(role) || ['d', 's', 'drain', 'source'].includes(pinName);
  }).length;
}

function isFetGate(
  component: Component,
  pin: Pin,
  switchRole: 'high-side-switch' | 'low-side-switch',
): boolean {
  const componentRole = component.fields['Role'] ?? component.fields['PatternRole'] ?? '';
  const roleMatchesSide = !componentRole || roleMatches(componentRole, switchRole);
  const pinRole = normalizeRole(pin.role ?? inferPinRole(pin, undefined) ?? '');
  const pinName = compact(pin.name ?? pin.number);
  return (
    isFet(component) &&
    roleMatchesSide &&
    (pinRole === 'gate' || pinName === 'g' || pinName === 'gate')
  );
}

function isLmg1210(component: Component, summary: BundleComponentSummary | undefined): boolean {
  return (
    summary?.id === 'component:ti-lmg1210' ||
    compact(summary?.name ?? '').includes('lmg1210') ||
    compact(component.componentId ?? '').includes('lmg1210') ||
    compact(component.value).includes('lmg1210') ||
    compact(component.symbol.assetId ?? '').includes('lmg1210') ||
    compact(component.fields['KiCadSymbol'] ?? '').includes('lmg1210')
  );
}

function isPassive(
  component: Component,
  kind: 'capacitor' | 'resistor' | 'inductor' | 'diode',
): boolean {
  const haystack = compact(
    [
      component.reference,
      component.value,
      component.symbol.assetId,
      component.fields['Kind'],
      component.fields['Role'],
      component.fields['KiCadSymbol'],
    ]
      .filter((item): item is string => !!item)
      .join(' '),
  );
  const prefixes = {
    capacitor: ['c'],
    resistor: ['r'],
    inductor: ['l'],
    diode: ['d'],
  }[kind];
  return (
    haystack.includes(kind) ||
    prefixes.some((prefix) => compact(component.reference).startsWith(prefix))
  );
}

function isFet(component: Component): boolean {
  const haystack = compact(
    [
      component.reference,
      component.value,
      component.symbol.assetId,
      component.fields['Kind'],
      component.fields['Role'],
      component.fields['KiCadSymbol'],
    ]
      .filter((item): item is string => !!item)
      .join(' '),
  );
  return (
    compact(component.reference).startsWith('q') ||
    haystack.includes('mosfet') ||
    haystack.includes('fet') ||
    haystack.includes('nchannelfet')
  );
}

function isOutputElectricalType(value: string | undefined): boolean {
  return ['output', 'power_out', 'power-output'].includes(normalizeRole(value ?? ''));
}

function endpointKey(componentId: string, pinNumber: string): string {
  return `${componentId}:${pinNumber}`;
}

function intentFinding(item: SchematicIntentFinding): SchematicQaFinding {
  return finding({
    code: item.code,
    severity: item.severity,
    category: 'intent',
    confidence: 1,
    objectIds: item.location.objectId ? [item.location.objectId] : [],
    message: item.message,
    remediation: item.remediation,
  });
}

function finding(input: {
  code: string;
  severity: SchematicQaFinding['severity'];
  category: SchematicQaFinding['category'];
  confidence: number;
  objectIds?: string[];
  sourceIds?: string[];
  message: string;
  remediation: string;
}): SchematicQaFinding {
  return {
    code: input.code,
    severity: input.severity,
    category: input.category,
    confidence: input.confidence,
    objectIds: [...new Set(input.objectIds ?? [])].sort(),
    sourceIds: [...new Set(input.sourceIds ?? [])].sort(),
    message: input.message,
    remediation: input.remediation,
  };
}

function proposal(input: {
  id: string;
  findingCode: string;
  confidence: number;
  summary: string;
  rationale: string;
  operations: SchematicQaProposalOperation[];
}): SchematicQaProposal {
  return {
    id: input.id,
    findingCode: input.findingCode,
    confidence: input.confidence,
    summary: input.summary,
    rationale: input.rationale,
    operations: input.operations,
    requiresApproval: true,
  };
}

function sortFindings(findings: SchematicQaFinding[]): SchematicQaFinding[] {
  return findings.sort((left, right) =>
    `${severityRank(left.severity)}:${left.code}:${left.objectIds.join(',')}:${left.message}`.localeCompare(
      `${severityRank(right.severity)}:${right.code}:${right.objectIds.join(',')}:${right.message}`,
    ),
  );
}

function sortProposals(proposals: SchematicQaProposal[]): SchematicQaProposal[] {
  const byId = new Map<string, SchematicQaProposal>();
  for (const proposalItem of proposals) byId.set(proposalItem.id, proposalItem);
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
}

function validateRepairRequest(intentPath: string, options: SchematicQaRepairOptions): void {
  if (options.proposalIds.length === 0)
    throw new PcbError(
      'INVALID_REQUEST',
      'At least one explicit proposal ID is required for schematic QA repair.',
    );
  if (new Set(options.proposalIds).size !== options.proposalIds.length)
    throw new PcbError('INVALID_REQUEST', 'Schematic QA repair proposal IDs must be unique.');
  if (extname(options.outputPath).toLowerCase() !== '.json')
    throw new PcbError(
      'INVALID_REQUEST',
      'Schematic QA repair output must use a .json extension.',
      'Write the repaired intent to a new JSON artifact, then review it before KiCad generation.',
    );
  if (resolve(intentPath) === resolve(options.outputPath))
    throw new PcbError(
      'INVALID_REQUEST',
      'Schematic QA repair cannot overwrite its source intent.',
      'Choose a different output path and review the generated intent before replacing anything.',
    );
}

function selectProposals(
  available: SchematicQaProposal[],
  requestedIds: string[],
): SchematicQaProposal[] {
  const byId = new Map(available.map((item) => [item.id, item]));
  const missing = requestedIds.filter((id) => !byId.has(id)).sort();
  if (missing.length > 0)
    throw new PcbError(
      'INVALID_REQUEST',
      `Schematic QA repair proposal IDs are not available for the current intent: ${missing.join(', ')}.`,
      'Run schematic qa propose again and select IDs from the current report.',
    );
  return requestedIds
    .map((id) => byId.get(id)!)
    .sort((left, right) => left.id.localeCompare(right.id));
}

function uniqueRepairOperations(
  operations: SchematicQaProposalOperation[],
): SchematicQaProposalOperation[] {
  const byOperation = new Map<string, SchematicQaProposalOperation>();
  for (const operation of operations) byOperation.set(canonical(operation), operation);
  return [...byOperation.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, operation]) => operation);
}

function applyRepairOperations(
  intent: SchematicIntent,
  rawOperations: SchematicQaProposalOperation[],
): SchematicQaFinding[] {
  const operations = uniqueRepairOperations(rawOperations);
  const blockers: SchematicQaFinding[] = [];
  const endpointTargets = new Map<string, Set<string>>();
  for (const operation of operations) {
    if (operation.kind !== 'connect-pin') continue;
    const key = endpointKey(operation.componentId, operation.pinNumber);
    const targets = endpointTargets.get(key) ?? new Set<string>();
    targets.add(operation.netId);
    endpointTargets.set(key, targets);
  }
  const conflicts = new Set(
    [...endpointTargets.entries()].filter(([, targets]) => targets.size > 1).map(([key]) => key),
  );

  for (const operation of operations) {
    if (operation.kind === 'add-support-component') {
      blockers.push(
        finding({
          code: 'SCH_QA_REPAIR_COMPONENT_ASSETS_REQUIRED',
          severity: 'error',
          category: 'support-circuit',
          confidence: 1,
          message: `Automatic creation of ${operation.role} is blocked because the proposal does not contain governed symbol, footprint, pin, and sheet bindings.`,
          remediation:
            'Resolve a manufacturer-backed component record first, then generate a fully specified add-component proposal.',
        }),
      );
      continue;
    }

    const key = endpointKey(operation.componentId, operation.pinNumber);
    if (conflicts.has(key)) {
      blockers.push(
        finding({
          code: 'SCH_QA_REPAIR_CONNECTION_CONFLICT',
          severity: 'error',
          category: 'connectivity',
          confidence: 1,
          objectIds: [operation.componentId, ...endpointTargets.get(key)!],
          message: `${operation.reference}.${operation.pinName} has selected proposals targeting multiple nets.`,
          remediation: 'Select only one target-net proposal for this pin and preview again.',
        }),
      );
      continue;
    }
    blockers.push(...applyConnectionRepair(intent, operation));
  }
  return blockers;
}

function applyConnectionRepair(
  intent: SchematicIntent,
  operation: Extract<SchematicQaProposalOperation, { kind: 'connect-pin' }>,
): SchematicQaFinding[] {
  const component = intent.components.find((item) => item.id === operation.componentId);
  const pin = component?.pins.find((item) => item.number === operation.pinNumber);
  const net = intent.nets.find((item) => item.id === operation.netId);
  if (
    !component ||
    !pin ||
    !net ||
    component.reference !== operation.reference ||
    (pin.name ?? pin.number) !== operation.pinName ||
    net.name !== operation.netName
  )
    return [
      finding({
        code: 'SCH_QA_REPAIR_STALE_OPERATION',
        severity: 'error',
        category: 'intent',
        confidence: 1,
        objectIds: [operation.componentId, operation.netId],
        message: `Repair operation for ${operation.reference}.${operation.pinName} no longer matches the current intent.`,
        remediation: 'Run schematic qa propose again and preview a fresh repair plan.',
      }),
    ];

  const endpoint = { componentId: component.id, pinNumber: pin.number };
  const previousNetIds = intent.connections
    .filter((connection) =>
      connection.endpoints.some(
        (item) =>
          item.componentId === endpoint.componentId && item.pinNumber === endpoint.pinNumber,
      ),
    )
    .map((connection) => connection.netId);
  const pinAlreadyTargetsNet =
    previousNetIds.length === 1 &&
    previousNetIds[0] === net.id &&
    pin.requiredNetId === net.id &&
    !pin.noConnect;
  if (pinAlreadyTargetsNet)
    return [
      finding({
        code: 'SCH_QA_REPAIR_NO_CHANGE',
        severity: 'error',
        category: 'connectivity',
        confidence: 1,
        objectIds: [component.id, net.id],
        message: `${component.reference}.${pin.name ?? pin.number} is already connected to ${net.name}.`,
        remediation:
          'Refresh the proposal report and select a repair that changes the current intent.',
      }),
    ];

  intent.connections = intent.connections
    .map((connection) => ({
      ...connection,
      endpoints: connection.endpoints.filter(
        (item) =>
          item.componentId !== endpoint.componentId || item.pinNumber !== endpoint.pinNumber,
      ),
    }))
    .filter((connection) => connection.endpoints.length > 0);
  const target = intent.connections
    .filter((connection) => connection.netId === net.id)
    .sort((left, right) => left.id.localeCompare(right.id))[0];
  if (target) target.endpoints.push(endpoint);
  else
    intent.connections.push({
      id: repairConnectionId(intent, component.id, pin.number, net.id),
      netId: net.id,
      endpoints: [endpoint],
      requirementIds: [],
      evidenceIds: [],
    });
  pin.requiredNetId = net.id;
  pin.noConnect = false;
  return [];
}

function repairConnectionId(
  intent: SchematicIntent,
  componentId: string,
  pinNumber: string,
  netId: string,
): string {
  const base = `connection:qa-${digest({ componentId, pinNumber, netId }).slice(7, 23)}`;
  if (!intent.connections.some((connection) => connection.id === base)) return base;
  let suffix = 2;
  while (intent.connections.some((connection) => connection.id === `${base}-${suffix}`)) suffix++;
  return `${base}-${suffix}`;
}

function repairSummary(
  before: SchematicQaAnalysisReport,
  after: SchematicQaAnalysisReport,
): SchematicQaRepairSummary {
  const beforeCounts = findingCounts(before.findings);
  const afterCounts = findingCounts(after.findings);
  return {
    beforeStatus: before.status,
    afterStatus: after.status,
    beforeErrors: severityCount(before.findings, 'error'),
    afterErrors: severityCount(after.findings, 'error'),
    beforeWarnings: severityCount(before.findings, 'warning'),
    afterWarnings: severityCount(after.findings, 'warning'),
    resolvedFindingCodes: [...beforeCounts]
      .filter(([code, count]) => (afterCounts.get(code) ?? 0) < count)
      .map(([code]) => code)
      .sort(),
  };
}

function repairOutcomeBlockers(
  selected: SchematicQaProposal[],
  before: SchematicQaAnalysisReport,
  after: SchematicQaAnalysisReport,
): SchematicQaFinding[] {
  const blockers: SchematicQaFinding[] = [];
  const beforeCounts = findingCounts(before.findings);
  const afterCounts = findingCounts(after.findings);
  for (const code of [...new Set(selected.map((item) => item.findingCode))].sort())
    if ((afterCounts.get(code) ?? 0) >= (beforeCounts.get(code) ?? 0))
      blockers.push(
        finding({
          code: 'SCH_QA_REPAIR_FINDING_UNRESOLVED',
          severity: 'error',
          category: 'connectivity',
          confidence: 1,
          message: `Selected repair did not reduce finding ${code}.`,
          remediation:
            'Review the proposed operations and manufacturer rule, then generate a corrected proposal.',
        }),
      );
  const beforeErrors = severityCount(before.findings, 'error');
  const afterErrors = severityCount(after.findings, 'error');
  if (afterErrors > beforeErrors)
    blockers.push(
      finding({
        code: 'SCH_QA_REPAIR_ERROR_REGRESSION',
        severity: 'error',
        category: 'connectivity',
        confidence: 1,
        message: `Selected repair increases QA errors from ${beforeErrors} to ${afterErrors}.`,
        remediation: 'Do not approve this plan; revise the selected repair set.',
      }),
    );
  const beforeWarnings = severityCount(before.findings, 'warning');
  const afterWarnings = severityCount(after.findings, 'warning');
  if (afterWarnings > beforeWarnings)
    blockers.push(
      finding({
        code: 'SCH_QA_REPAIR_WARNING_REGRESSION',
        severity: 'warning',
        category: 'connectivity',
        confidence: 1,
        message: `Selected repair increases QA warnings from ${beforeWarnings} to ${afterWarnings}.`,
        remediation: 'Review the new warnings before approving the repair plan.',
      }),
    );
  return blockers;
}

function findingCounts(findings: SchematicQaFinding[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of findings) counts.set(item.code, (counts.get(item.code) ?? 0) + 1);
  return counts;
}

function severityCount(
  findings: SchematicQaFinding[],
  severity: SchematicQaFinding['severity'],
): number {
  return findings.filter((item) => item.severity === severity).length;
}

function digest(value: unknown): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(canonical(value)).digest('hex')}`;
}

function digestText(value: string): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(value).digest('hex')}`;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}

function severityRank(severity: SchematicQaFinding['severity']): number {
  return severity === 'error' ? 0 : severity === 'warning' ? 1 : 2;
}

function roleMatches(left: string, right: string): boolean {
  const normalizedLeft = normalizeRole(left);
  const normalizedRight = normalizeRole(right);
  return normalizedLeft === normalizedRight || compact(left) === compact(right);
}

function normalizeRole(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, '-')
    .replace(/[^a-z0-9+-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function compact(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function slug(value: string): string {
  const normalized = normalizeRole(value).replace(/[^a-z0-9:-]+/g, '-');
  return normalized || 'item';
}
