import {
  architectureIntentSchema,
  systemPlanSchema,
  type DesignSpecification,
  type SystemPlan,
} from '@pcb/contracts';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';
import type { RequirementsPolicyService } from './requirements-policy-service.js';

export class SystemArchitectureService {
  constructor(
    private readonly requirements: RequirementsPolicyService,
    private readonly documents: StructuredDocumentPort,
  ) {}

  async generate(specificationPath: string, intentPath?: string): Promise<SystemPlan> {
    const specification = await this.requirements.validateSpecification(specificationPath);
    const intent = intentPath
      ? parseIntent(await this.documents.load(intentPath))
      : architectureIntentSchema.parse({});
    const rootId = `block:${specification.id}:system`;
    const blocks: SystemPlan['blocks'] = [rootBlock(specification, rootId)];
    for (const rail of specification.electrical.supplyRails) blocks.push(powerBlock(rail, rootId));
    for (const item of specification.interfaces) blocks.push(interfaceBlock(item, rootId));
    blocks.push(...intent.blocks.map((block) => ({ ...block, constraints: [] })));
    validateHierarchy(blocks, rootId);
    const requirements = requirementInventory(specification);
    const explicit = new Map(
      intent.allocations.map((allocation) => [allocation.requirementId, allocation]),
    );
    for (const allocation of intent.allocations) {
      if (!requirements.some(({ id }) => id === allocation.requirementId))
        throw new PcbError(
          'INVALID_REQUEST',
          `Unknown requirement allocation: ${allocation.requirementId}.`,
        );
      if (!blocks.some(({ id }) => id === allocation.blockId))
        throw new PcbError('INVALID_REQUEST', `Unknown allocation block: ${allocation.blockId}.`);
    }
    const allocations = requirements.map((requirement) => {
      const assigned = explicit.get(requirement.id);
      const automaticBlockId = automaticAllocation(requirement.path, specification, rootId);
      const blockId =
        assigned?.blockId ?? (intent.allocationMode === 'automatic' ? automaticBlockId : null);
      return {
        requirementId: requirement.id,
        blockId,
        status: blockId ? ('allocated' as const) : ('unresolved' as const),
        rationale:
          assigned?.rationale ??
          (blockId
            ? 'Deterministic allocation from requirement path.'
            : 'Explicit allocation is required.'),
      };
    });
    const blockers = allocations
      .filter(({ status }) => status === 'unresolved')
      .map(({ requirementId }) => ({
        code: 'UNRESOLVED_ALLOCATION' as const,
        requirementId,
        message: `${requirementId} must be allocated before schematic approval.`,
      }));
    return systemPlanSchema.parse({
      schemaVersion: '1.0',
      id: `plan:${specification.id}`,
      specification: { id: specification.id, version: specification.version },
      status: blockers.length ? 'blocked' : 'ready',
      blocks,
      interfaces: specification.interfaces.map((item) => ({
        id: `connection:${item.id}`,
        protocol: item.protocol,
        endpoints: [
          { blockId: rootId, portId: `port:${item.id}:system` },
          { blockId: `block:${item.id}`, portId: `port:${item.id}:external` },
        ],
        constraints: item.notes,
      })),
      powerDomains: specification.electrical.supplyRails.map((rail) => ({
        id: `power-domain:${rail.id}`,
        railId: rail.id,
        nominal: rail.nominal,
        sourceBlockId: `block:${rail.id}`,
        memberBlockIds: blocks
          .filter(({ id }) => id !== rootId && id !== `block:${rail.id}`)
          .map(({ id }) => id),
      })),
      requirements,
      allocations,
      schematicApproval: { allowed: blockers.length === 0, blockers },
    });
  }
}

function rootBlock(specification: DesignSpecification, id: string): SystemPlan['blocks'][number] {
  return {
    id,
    name: specification.title,
    purpose: 'System boundary and top-level requirement owner.',
    parentId: null,
    ports: specification.interfaces.map((item) => ({
      id: `port:${item.id}:system`,
      name: item.id,
      direction: 'bidirectional',
      kind: 'communication',
      protocol: item.protocol,
      constraints: item.notes,
    })),
    constraints: [
      {
        path: 'environmental.operatingTemperature.minimum',
        value: specification.environmental.operatingTemperature.minimum,
        sourceRequirementId: 'req:environment:temperature-minimum',
      },
      {
        path: 'environmental.operatingTemperature.maximum',
        value: specification.environmental.operatingTemperature.maximum,
        sourceRequirementId: 'req:environment:temperature-maximum',
      },
      ...specification.compliance.standards.map((standard) => ({
        path: 'compliance.standards',
        value: standard,
        sourceRequirementId: `req:compliance:${slug(standard)}`,
      })),
    ],
  };
}
function powerBlock(
  rail: DesignSpecification['electrical']['supplyRails'][number],
  parentId: string,
): SystemPlan['blocks'][number] {
  return {
    id: `block:${rail.id}`,
    name: rail.id,
    purpose: `Generate and distribute the ${rail.id} power domain.`,
    parentId,
    ports: [
      {
        id: `port:${rail.id}:input`,
        name: 'Source',
        direction: 'power-input',
        kind: 'power',
        constraints: [],
      },
      {
        id: `port:${rail.id}:output`,
        name: rail.id,
        direction: 'power-output',
        kind: 'power',
        constraints: [],
      },
    ],
    constraints: [
      {
        path: `electrical.supplyRails.${rail.id}.nominal`,
        value: rail.nominal,
        sourceRequirementId: `req:rail:${rail.id}:nominal`,
      },
      ...(rail.maximumCurrent
        ? [
            {
              path: `electrical.supplyRails.${rail.id}.maximumCurrent`,
              value: rail.maximumCurrent,
              sourceRequirementId: `req:rail:${rail.id}:current`,
            },
          ]
        : []),
    ],
  };
}
function interfaceBlock(
  item: DesignSpecification['interfaces'][number],
  parentId: string,
): SystemPlan['blocks'][number] {
  return {
    id: `block:${item.id}`,
    name: item.id,
    purpose: `Implement the ${item.protocol} interface.`,
    parentId,
    ports: [
      {
        id: `port:${item.id}:external`,
        name: 'External',
        direction: 'bidirectional',
        kind: 'communication',
        protocol: item.protocol,
        constraints: item.notes,
      },
      {
        id: `port:${item.id}:internal`,
        name: 'Internal',
        direction: 'bidirectional',
        kind: 'digital',
        protocol: item.protocol,
        constraints: [],
      },
    ],
    constraints: item.maximumFrequency
      ? [
          {
            path: `interfaces.${item.id}.maximumFrequency`,
            value: item.maximumFrequency,
            sourceRequirementId: `req:interface:${item.id}:frequency`,
          },
        ]
      : [],
  };
}
function requirementInventory(specification: DesignSpecification): SystemPlan['requirements'] {
  const result: SystemPlan['requirements'] = [];
  for (const rail of specification.electrical.supplyRails) {
    result.push({
      id: `req:rail:${rail.id}:nominal`,
      path: `electrical.supplyRails.${rail.id}.nominal`,
      statement: `${rail.id} nominal voltage`,
      value: rail.nominal,
    });
    if (rail.maximumCurrent)
      result.push({
        id: `req:rail:${rail.id}:current`,
        path: `electrical.supplyRails.${rail.id}.maximumCurrent`,
        statement: `${rail.id} maximum current`,
        value: rail.maximumCurrent,
      });
  }
  for (const item of specification.interfaces) {
    result.push({
      id: `req:interface:${item.id}`,
      path: `interfaces.${item.id}`,
      statement: `Implement ${item.protocol} interface`,
    });
    if (item.maximumFrequency)
      result.push({
        id: `req:interface:${item.id}:frequency`,
        path: `interfaces.${item.id}.maximumFrequency`,
        statement: `${item.id} maximum frequency`,
        value: item.maximumFrequency,
      });
  }
  if (specification.electrical.powerBudget)
    result.push({
      id: 'req:electrical:power-budget',
      path: 'electrical.powerBudget',
      statement: 'Meet total power budget',
      value: specification.electrical.powerBudget,
    });
  result.push({
    id: 'req:environment:temperature-minimum',
    path: 'environmental.operatingTemperature.minimum',
    statement: 'Meet minimum operating temperature',
    value: specification.environmental.operatingTemperature.minimum,
  });
  result.push({
    id: 'req:environment:temperature-maximum',
    path: 'environmental.operatingTemperature.maximum',
    statement: 'Meet maximum operating temperature',
    value: specification.environmental.operatingTemperature.maximum,
  });
  if (specification.environmental.ingressProtection !== 'none')
    result.push({
      id: 'req:environment:ingress-protection',
      path: 'environmental.ingressProtection',
      statement: 'Meet ingress protection requirement',
      value: specification.environmental.ingressProtection,
    });
  for (const [name, path, value] of [
    ['maximum-width', 'mechanical.maximumWidth', specification.mechanical.maximumWidth],
    ['maximum-height', 'mechanical.maximumHeight', specification.mechanical.maximumHeight],
    ['maximum-thickness', 'mechanical.maximumThickness', specification.mechanical.maximumThickness],
  ] as const)
    if (value)
      result.push({
        id: `req:mechanical:${name}`,
        path,
        statement: `Meet mechanical ${name.replace('-', ' ')}`,
        value,
      });
  if (specification.mechanical.mountingHoleCount > 0)
    result.push({
      id: 'req:mechanical:mounting-holes',
      path: 'mechanical.mountingHoleCount',
      statement: 'Provide mounting holes',
      value: specification.mechanical.mountingHoleCount,
    });
  for (const standard of specification.compliance.standards)
    result.push({
      id: `req:compliance:${slug(standard)}`,
      path: 'compliance.standards',
      statement: `Comply with ${standard}`,
      value: standard,
    });
  for (const [name, path, value] of [
    [
      'minimum-trace-width',
      'manufacturing.minimumTraceWidth',
      specification.manufacturing.minimumTraceWidth,
    ],
    [
      'minimum-clearance',
      'manufacturing.minimumClearance',
      specification.manufacturing.minimumClearance,
    ],
    [
      'minimum-via-drill',
      'manufacturing.minimumViaDrill',
      specification.manufacturing.minimumViaDrill,
    ],
  ] as const)
    if (value)
      result.push({
        id: `req:manufacturing:${name}`,
        path,
        statement: `Meet manufacturing ${name.replaceAll('-', ' ')}`,
        value,
      });
  result.push({
    id: 'req:manufacturing:layer-count',
    path: 'manufacturing.preferredLayerCount',
    statement: 'Use preferred layer count',
    value: specification.manufacturing.preferredLayerCount,
  });
  if (specification.cost.maximumUnitCost !== undefined)
    result.push({
      id: 'req:cost:maximum-unit-cost',
      path: 'cost.maximumUnitCost',
      statement: `Meet maximum unit cost in ${specification.cost.currency}`,
      value: specification.cost.maximumUnitCost,
    });
  if (specification.lifecycle.minimumYears > 0)
    result.push({
      id: 'req:lifecycle:minimum-years',
      path: 'lifecycle.minimumYears',
      statement: 'Meet minimum product lifecycle',
      value: specification.lifecycle.minimumYears,
    });
  return result.sort((left, right) => left.id.localeCompare(right.id));
}
function automaticAllocation(
  path: string,
  specification: DesignSpecification,
  rootId: string,
): string {
  const rail = specification.electrical.supplyRails.find(({ id }) => path.includes(id));
  if (rail) return `block:${rail.id}`;
  const item = specification.interfaces.find(({ id }) => path.includes(id));
  return item ? `block:${item.id}` : rootId;
}
function validateHierarchy(blocks: SystemPlan['blocks'], rootId: string): void {
  const ids = blocks.map(({ id }) => id);
  if (new Set(ids).size !== ids.length)
    throw new PcbError('INVALID_REQUEST', 'Architecture block identities must be unique.');
  const known = new Set(ids);
  for (const block of blocks)
    if (block.id !== rootId && (!block.parentId || !known.has(block.parentId)))
      throw new PcbError('INVALID_REQUEST', `Block ${block.id} has an unknown parent.`);
  for (const block of blocks) {
    const seen = new Set<string>();
    let cursor: string | null = block.id;
    while (cursor) {
      if (seen.has(cursor))
        throw new PcbError('INVALID_REQUEST', `Hierarchy cycle detected at ${cursor}.`);
      seen.add(cursor);
      cursor = blocks.find(({ id }) => id === cursor)?.parentId ?? null;
    }
  }
}
function parseIntent(value: unknown) {
  try {
    return architectureIntentSchema.parse(value);
  } catch (error) {
    throw new PcbError(
      'INVALID_REQUEST',
      `Invalid architecture intent: ${error instanceof Error ? error.message : String(error)}`,
      'Correct the intent blocks and allocations, then retry.',
      { cause: error },
    );
  }
}
function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
