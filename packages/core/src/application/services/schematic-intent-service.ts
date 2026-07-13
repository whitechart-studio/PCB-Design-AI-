import { ZodError } from 'zod';
import {
  schematicIntentSchema,
  schematicIntentValidationReportSchema,
  type SchematicIntent,
  type SchematicIntentFinding,
  type SchematicIntentValidationReport,
} from '@pcb/contracts';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

export class SchematicIntentService {
  constructor(private readonly documents: StructuredDocumentPort) {}

  async validate(path: string): Promise<SchematicIntentValidationReport> {
    const intent = parseSchematicIntent(await this.documents.load(path));
    const findings = validateSchematicIntent(intent);
    return schematicIntentValidationReportSchema.parse({
      schemaVersion: '1.0',
      intentId: intent.id,
      valid: !findings.some((finding) => finding.severity === 'error'),
      findings,
    });
  }
}

export function parseSchematicIntent(input: unknown): SchematicIntent {
  try {
    return schematicIntentSchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError)
      throw new PcbError(
        'INVALID_REQUEST',
        `Schematic intent is invalid: ${error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join('; ')}`,
        'Correct the SchematicIntent JSON/YAML fields and retry.',
        { cause: error },
      );
    throw error;
  }
}

export function validateSchematicIntent(intent: SchematicIntent): SchematicIntentFinding[] {
  const findings: SchematicIntentFinding[] = [];
  const objectIds = [
    ['intent', intent.id],
    ...intent.sheets.map((sheet) => ['sheet', sheet.id] as const),
    ...intent.components.map((component) => ['component', component.id] as const),
    ...intent.nets.map((net) => ['net', net.id] as const),
    ...intent.connections.map((connection) => ['connection', connection.id] as const),
    ...intent.supportCircuits.map(
      (supportCircuit) => ['supportCircuit', supportCircuit.id] as const,
    ),
    ...intent.layoutHints.map((layoutHint) => ['layoutHint', layoutHint.id] as const),
    ...intent.approvalGates.map((approvalGate) => ['approvalGate', approvalGate.id] as const),
  ];
  const counts = new Map<string, number>();
  for (const [, id] of objectIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const [id] of [...counts].filter(([, count]) => count > 1))
    add(
      findings,
      'SCH_INTENT_DUPLICATE_ID',
      'error',
      'object',
      id,
      `Object ID ${id} is reused.`,
      'Assign stable unique IDs across the intent document.',
    );

  for (const requirementId of intent.unallocatedRequirementIds)
    add(
      findings,
      'SCH_INTENT_REQUIREMENT_UNALLOCATED',
      'error',
      'intent',
      intent.id,
      `Requirement ${requirementId} is not allocated to schematic intent.`,
      'Allocate the requirement to a sheet, component, net, connection, support circuit, or approval gate.',
    );

  const sheets = new Set(intent.sheets.map((sheet) => sheet.id));
  for (const sheet of intent.sheets) {
    if (sheet.parentId && !sheets.has(sheet.parentId))
      add(
        findings,
        'SCH_INTENT_SHEET_PARENT_MISSING',
        'error',
        'sheet',
        sheet.id,
        `Sheet ${sheet.id} references missing parent ${sheet.parentId}.`,
        'Reference an existing parent sheet or remove parentId.',
      );
    if (sheet.parentId === sheet.id)
      add(
        findings,
        'SCH_INTENT_SHEET_PARENT_SELF',
        'error',
        'sheet',
        sheet.id,
        `Sheet ${sheet.id} cannot be its own parent.`,
        'Use a different parent sheet ID.',
      );
  }

  const nets = new Set(intent.nets.map((net) => net.id));
  const components = new Map(intent.components.map((component) => [component.id, component]));
  const connectedNetIds = new Set<string>();
  const connectedPins = new Set<string>();
  for (const component of intent.components) {
    if (!sheets.has(component.sheetId))
      add(
        findings,
        'SCH_INTENT_COMPONENT_SHEET_MISSING',
        'error',
        'component',
        component.id,
        `Component ${component.id} references missing sheet ${component.sheetId}.`,
        'Place the component on an existing sheet.',
      );
    if (!component.symbol.assetId || !component.symbol.fingerprint)
      add(
        findings,
        'SCH_INTENT_COMPONENT_SYMBOL_UNRESOLVED',
        'error',
        'component',
        component.id,
        `Component ${component.id} has an unresolved symbol asset.`,
        'Reference an approved symbol asset with revision and fingerprint.',
      );
    if (!component.footprint.assetId || !component.footprint.fingerprint)
      add(
        findings,
        'SCH_INTENT_COMPONENT_FOOTPRINT_UNRESOLVED',
        'error',
        'component',
        component.id,
        `Component ${component.id} has an unresolved footprint asset.`,
        'Reference an approved footprint asset with revision and fingerprint.',
      );
    const pinNumbers = new Set<string>();
    for (const pin of component.pins) {
      if (pinNumbers.has(pin.number))
        add(
          findings,
          'SCH_INTENT_PIN_DUPLICATE',
          'error',
          'component',
          component.id,
          `Component ${component.id} declares pin ${pin.number} more than once.`,
          'Keep one binding per physical/logical pin number.',
        );
      pinNumbers.add(pin.number);
      if (pin.requiredNetId && !nets.has(pin.requiredNetId))
        add(
          findings,
          'SCH_INTENT_PIN_REQUIRED_NET_MISSING',
          'error',
          'component',
          component.id,
          `Component ${component.id} pin ${pin.number} requires missing net ${pin.requiredNetId}.`,
          'Reference an existing net or remove the requiredNetId.',
        );
    }
    const requiredSupportCircuits = parseCsv(component.fields['RequiredSupportCircuits']);
    for (const kind of requiredSupportCircuits)
      if (!intent.supportCircuits.some((supportCircuit) => supportCircuit.kind === kind))
        add(
          findings,
          'SCH_INTENT_REQUIRED_SUPPORT_CIRCUIT_MISSING',
          'error',
          'component',
          component.id,
          `Component ${component.id} requires support circuit ${kind}.`,
          'Add a matching supportCircuits entry generated from governed component intelligence.',
        );
  }

  for (const net of intent.nets)
    if (net.sheetId && !sheets.has(net.sheetId))
      add(
        findings,
        'SCH_INTENT_NET_SHEET_MISSING',
        'error',
        'net',
        net.id,
        `Net ${net.id} references missing sheet ${net.sheetId}.`,
        'Reference an existing sheet or leave sheetId unset for cross-sheet nets.',
      );

  for (const connection of intent.connections) {
    if (!nets.has(connection.netId))
      add(
        findings,
        'SCH_INTENT_CONNECTION_NET_MISSING',
        'error',
        'connection',
        connection.id,
        `Connection ${connection.id} references missing net ${connection.netId}.`,
        'Reference an existing net.',
      );
    else connectedNetIds.add(connection.netId);
    for (const endpoint of connection.endpoints) {
      const component = components.get(endpoint.componentId);
      if (!component) {
        add(
          findings,
          'SCH_INTENT_ENDPOINT_COMPONENT_MISSING',
          'error',
          'connection',
          connection.id,
          `Connection ${connection.id} references missing component ${endpoint.componentId}.`,
          'Reference an existing component.',
        );
        continue;
      }
      const pin = component.pins.find((candidate) => candidate.number === endpoint.pinNumber);
      if (!pin) {
        add(
          findings,
          'SCH_INTENT_ENDPOINT_PIN_MISSING',
          'error',
          'connection',
          connection.id,
          `Connection ${connection.id} references missing pin ${endpoint.componentId}.${endpoint.pinNumber}.`,
          'Reference a declared component pin.',
        );
        continue;
      }
      if (pin.noConnect)
        add(
          findings,
          'SCH_INTENT_ENDPOINT_NO_CONNECT',
          'error',
          'connection',
          connection.id,
          `Connection ${connection.id} attaches no-connect pin ${endpoint.componentId}.${endpoint.pinNumber}.`,
          'Remove the endpoint or clear the pin noConnect flag.',
        );
      connectedPins.add(`${endpoint.componentId}:${endpoint.pinNumber}`);
    }
  }

  for (const component of intent.components)
    for (const pin of component.pins)
      if (pin.requiredNetId && !connectedPins.has(`${component.id}:${pin.number}`))
        add(
          findings,
          'SCH_INTENT_REQUIRED_PIN_UNCONNECTED',
          'error',
          'component',
          component.id,
          `Required pin ${component.id}.${pin.number} is not connected.`,
          'Add a connection endpoint for the required pin.',
        );
  for (const net of intent.nets)
    if (net.required && !connectedNetIds.has(net.id))
      add(
        findings,
        'SCH_INTENT_REQUIRED_NET_UNCONNECTED',
        'error',
        'net',
        net.id,
        `Required net ${net.id} is not connected.`,
        'Add at least one connection for the required net.',
      );

  for (const supportCircuit of intent.supportCircuits) {
    if (!sheets.has(supportCircuit.sheetId))
      add(
        findings,
        'SCH_INTENT_SUPPORT_SHEET_MISSING',
        'error',
        'supportCircuit',
        supportCircuit.id,
        `Support circuit ${supportCircuit.id} references missing sheet ${supportCircuit.sheetId}.`,
        'Reference an existing sheet.',
      );
    for (const componentId of supportCircuit.generatedComponentIds)
      if (!components.has(componentId))
        add(
          findings,
          'SCH_INTENT_SUPPORT_COMPONENT_MISSING',
          'error',
          'supportCircuit',
          supportCircuit.id,
          `Support circuit ${supportCircuit.id} references missing component ${componentId}.`,
          'Reference an existing generated component.',
        );
    for (const netId of supportCircuit.netIds)
      if (!nets.has(netId))
        add(
          findings,
          'SCH_INTENT_SUPPORT_NET_MISSING',
          'error',
          'supportCircuit',
          supportCircuit.id,
          `Support circuit ${supportCircuit.id} references missing net ${netId}.`,
          'Reference an existing net.',
        );
  }

  const knownObjectIds = new Set(objectIds.map(([, id]) => id));
  for (const layoutHint of intent.layoutHints)
    for (const objectId of layoutHint.objectIds)
      if (!knownObjectIds.has(objectId))
        add(
          findings,
          'SCH_INTENT_LAYOUT_OBJECT_MISSING',
          'warning',
          'layoutHint',
          layoutHint.id,
          `Layout hint ${layoutHint.id} references unknown object ${objectId}.`,
          'Reference an existing intent object or remove the layout hint object.',
        );

  for (const approvalGate of intent.approvalGates)
    if (approvalGate.status === 'blocked')
      add(
        findings,
        'SCH_INTENT_APPROVAL_BLOCKED',
        'error',
        'approvalGate',
        approvalGate.id,
        `Approval gate ${approvalGate.check} is blocked.`,
        'Resolve the blocking approval gate before writing a schematic.',
      );

  return findings.sort((left, right) =>
    `${left.code}:${left.location.objectType}:${left.location.objectId ?? ''}`.localeCompare(
      `${right.code}:${right.location.objectType}:${right.location.objectId ?? ''}`,
    ),
  );
}

function parseCsv(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function add(
  findings: SchematicIntentFinding[],
  code: SchematicIntentFinding['code'],
  severity: SchematicIntentFinding['severity'],
  objectType: string,
  objectId: string | undefined,
  message: string,
  remediation: string,
): void {
  findings.push({
    code,
    severity,
    location: { objectType, ...(objectId ? { objectId } : {}) },
    message,
    remediation,
  });
}
