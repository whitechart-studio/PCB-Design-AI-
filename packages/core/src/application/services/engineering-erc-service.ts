import { createHash } from 'node:crypto';
import {
  engineeringErcPolicySchema,
  type CheckFinding,
  type CheckReport,
  type EngineeringErcPolicy,
} from '@pcb/contracts';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';
import type { SchematicService } from './schematic-service.js';

export class EngineeringErcService {
  public constructor(
    private readonly schematic: SchematicService,
    private readonly documents: StructuredDocumentPort,
  ) {}

  public async run(path: string, policyPath?: string): Promise<CheckReport> {
    const policy = await this.policy(policyPath);
    const [model, netlist] = await Promise.all([
      this.schematic.inspect(path),
      this.schematic.netlist(path),
    ]);
    const components = new Map(model.symbols.map((symbol) => [symbol.id, symbol]));
    const findings: CheckFinding[] = [];
    for (const endpoint of netlist.unconnectedPins.filter((pin) =>
      /input/i.test(pin.electricalType),
    ))
      findings.push(
        this.finding(
          'ENG_FLOATING_INPUT',
          'error',
          `Input ${endpoint.reference}.${endpoint.pinNumber} is floating.`,
          endpoint.symbolId,
          'Connect the input or document a scoped suppression.',
        ),
      );

    for (const symbol of model.symbols.filter((item) => /^U/i.test(item.reference))) {
      const connectedNets = netlist.nets.filter((net) =>
        net.endpoints.some((endpoint) => endpoint.symbolId === symbol.id),
      );
      const hasDecoupling = connectedNets.some((net) =>
        net.endpoints.some((endpoint) => /^C/i.test(endpoint.reference)),
      );
      if (!hasDecoupling)
        findings.push(
          this.finding(
            'ENG_DECOUPLING_MISSING',
            'warning',
            `${symbol.reference} has no connected decoupling capacitor.`,
            symbol.id,
            'Add local decoupling supported by the device datasheet.',
          ),
        );
      for (const suffix of ['VOLTAGE_METADATA_MISSING', 'POWER_RATING_METADATA_MISSING'])
        findings.push(
          this.finding(
            `ENG_${suffix}`,
            'warning',
            `${symbol.reference} lacks ${suffix === 'VOLTAGE_METADATA_MISSING' ? 'voltage-domain' : 'power-rating'} evidence.`,
            symbol.id,
            'Attach approved component ratings and operating-domain evidence.',
          ),
        );
    }

    for (const net of netlist.nets.filter((item) => /I2C|SCL|SDA/i.test(item.name))) {
      const resistors = net.endpoints
        .map((endpoint) => components.get(endpoint.symbolId))
        .filter((symbol) => symbol && /^R/i.test(symbol.reference));
      if (resistors.length === 0)
        findings.push(
          this.finding(
            'ENG_PULLUP_MISSING',
            'warning',
            `${net.name} has no visible pull-up resistor.`,
            net.id,
            'Add and size pull-ups from bus capacitance and timing limits.',
          ),
        );
      for (const resistor of resistors) {
        const ohms = parseResistance(resistor!.value);
        if (
          ohms === undefined ||
          ohms < policy.pullUpOhms.minimum ||
          ohms > policy.pullUpOhms.maximum
        )
          findings.push(
            this.finding(
              'ENG_PULLUP_WEAK',
              'warning',
              `${resistor!.reference} is outside the ${policy.pullUpOhms.minimum}-${policy.pullUpOhms.maximum} ohm policy.`,
              resistor!.id,
              'Select a pull-up within the approved calculated range.',
            ),
          );
      }
    }
    const hasProtection = model.symbols.some((symbol) =>
      /TVS|ESD|PROTECT/i.test(`${symbol.reference} ${symbol.value}`),
    );
    for (const net of netlist.nets.filter((item) => /USB|CAN|ETH/i.test(item.name)))
      if (!hasProtection)
        findings.push(
          this.finding(
            'ENG_INTERFACE_PROTECTION_MISSING',
            'warning',
            `${net.name} has no visible protection device.`,
            net.id,
            'Add protection or record a scoped evidence-backed suppression.',
          ),
        );

    const governed = findings.map((finding) => applySuppression(finding, policy));
    const active = governed.filter((finding) => !finding.excluded);
    const errors = active.filter((finding) => finding.severity === 'error').length;
    const warnings = active.filter((finding) => finding.severity === 'warning').length;
    return {
      kind: 'erc',
      source: path,
      passed:
        policy.failOn === 'never' ||
        (errors === 0 && (policy.failOn !== 'warning' || warnings === 0)),
      findings: governed,
      counts: {
        total: governed.length,
        error: errors,
        warning: warnings,
        info: active.filter((finding) => finding.severity === 'info').length,
        excluded: governed.filter((finding) => finding.excluded).length,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  private async policy(path?: string): Promise<EngineeringErcPolicy> {
    if (!path) return engineeringErcPolicySchema.parse({ schemaVersion: '1.0' });
    const parsed = engineeringErcPolicySchema.safeParse(await this.documents.load(path));
    if (!parsed.success)
      throw new PcbError(
        'INVALID_REQUEST',
        'Invalid engineering ERC policy.',
        parsed.error.message,
      );
    return parsed.data;
  }

  private finding(
    code: string,
    severity: 'error' | 'warning',
    message: string,
    scope: string,
    remediation: string,
  ): CheckFinding {
    return {
      id: `finding:${createHash('sha256').update(`${code}:${scope}`).digest('hex').slice(0, 20)}`,
      code,
      severity,
      message,
      rule: code,
      objects: [{ uuid: scope, description: scope }],
      remediation,
      excluded: false,
    };
  }
}

function applySuppression(finding: CheckFinding, policy: EngineeringErcPolicy): CheckFinding {
  const match = policy.suppressions.find(
    (item) =>
      item.code === finding.code && finding.objects?.some((object) => object.uuid === item.scope),
  );
  return match
    ? {
        ...finding,
        severity: 'info',
        excluded: true,
        message: `${finding.message} Suppressed: ${match.justification}`,
      }
    : finding;
}
function parseResistance(value: string): number | undefined {
  const match = /^\s*(\d+(?:\.\d+)?)\s*([kKmM]?)\s*(?:ohm|Ω)?\s*$/.exec(value);
  if (!match) return undefined;
  const factor = match[2]?.toLowerCase() === 'k' ? 1e3 : match[2]?.toLowerCase() === 'm' ? 1e6 : 1;
  return Number(match[1]) * factor;
}
