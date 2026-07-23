import type {
  GeneratedSchematicPcbReadiness,
  GeneratedSchematicVisualQa,
  SchematicIntent,
  SchematicIntentFinding,
  SchematicProductionQuality,
  SchematicProductionQualityCategory,
  SchematicWritePreview,
} from '@pcb/contracts';

const productionThreshold = 70;

export function buildProductionQuality(
  categories: Omit<SchematicProductionQualityCategory, 'passed'>[],
  threshold = productionThreshold,
): SchematicProductionQuality {
  const scored = categories.map((category) => ({
    ...category,
    score: clampScore(category.score),
    passed: clampScore(category.score) >= threshold,
  }));
  return {
    threshold,
    overallScore: Math.round(
      scored.reduce((total, category) => total + category.score, 0) / scored.length,
    ),
    passed: scored.every((category) => category.passed),
    categories: scored,
  };
}

export function previewProductionQuality(
  intent: SchematicIntent,
  preview: Pick<
    SchematicWritePreview,
    'drawingSheet' | 'placementPlan' | 'wiringPlan' | 'hierarchyPlan' | 'findings'
  >,
): SchematicProductionQuality {
  const componentsWithFootprints = intent.components.filter((component) =>
    component.footprint.assetId?.trim(),
  ).length;
  const productionComponents = intent.components.filter(
    (component) => !isTruthyField(component.fields, ['dnp', 'excludeFromBom', 'excludedFromBom']),
  ).length;
  const catalogGeometryCount = preview.placementPlan.componentPlacements.filter(
    (placement) => placement.geometrySource === 'catalog',
  ).length;
  const placementCount = preview.placementPlan.componentPlacements.length;
  const symbolGeometryScore = preview.findings.some(
    (finding) => finding.severity === 'error' && finding.code.startsWith('SCH_SYMBOL'),
  )
    ? findingsScore(preview.findings, ['SCH_SYMBOL'])
    : Math.max(70, coverageScore(catalogGeometryCount, placementCount, 70));
  const requiredNetCount = intent.nets.filter((net) => net.required).length;
  const connectedRequiredNetCount = intent.nets.filter(
    (net) =>
      net.required &&
      intent.connections.some(
        (connection) => connection.netId === net.id && connection.endpoints.length > 0,
      ),
  ).length;

  return buildProductionQuality([
    {
      id: 'quality:intent',
      name: 'Intent Semantics',
      score: findingsScore(preview.findings, [
        'SCH_INTENT',
        'SCH_WRITE',
        'SCH_SYMBOL',
        'SCH_ROUTE_REQUIRED_NET_UNCONNECTED',
      ]),
      summary: 'Intent must be structurally valid before KiCad files are written.',
    },
    {
      id: 'quality:title-block',
      name: 'Title Block',
      score: preview.drawingSheet.requiredFieldsPresent ? 100 : 70,
      summary: preview.drawingSheet.requiredFieldsPresent
        ? 'Release title-block metadata is present.'
        : 'Draft title-block metadata is usable but still needs release fields.',
    },
    {
      id: 'quality:symbol-geometry',
      name: 'Symbol Geometry',
      score: symbolGeometryScore,
      summary: `${catalogGeometryCount}/${placementCount} component placement(s) use catalog pin geometry.`,
    },
    {
      id: 'quality:placement',
      name: 'Placement',
      score: findingsScore(preview.findings, ['SCH_PLACE']),
      summary: 'Placement must stay inside the drawing frame without component overlap.',
    },
    {
      id: 'quality:routing',
      name: 'Routing Plan',
      score: Math.min(
        findingsScore(preview.findings, ['SCH_ROUTE']),
        coverageScore(connectedRequiredNetCount, requiredNetCount, 70),
      ),
      summary: `${connectedRequiredNetCount}/${requiredNetCount} required net(s) have route endpoints.`,
    },
    {
      id: 'quality:hierarchy',
      name: 'Hierarchy',
      score: findingsScore(preview.findings, ['SCH_WRITE_ROOT_SHEET_COUNT', 'SCH_WRITE_DUPLICATE']),
      summary: `${preview.hierarchyPlan.sheetPorts.length} deterministic sheet port(s) planned.`,
    },
    {
      id: 'quality:pcb-handoff',
      name: 'PCB Handoff',
      score: coverageScore(componentsWithFootprints, productionComponents, 70),
      summary: `${componentsWithFootprints}/${productionComponents} production component(s) have footprint assignments.`,
    },
  ]);
}

export function validationProductionQuality(args: {
  intentFindings: SchematicIntentFinding[];
  netlistFindings: SchematicIntentFinding[];
  ercFindingCount: number;
  ercPassed: boolean | undefined;
  pcbReadiness: GeneratedSchematicPcbReadiness;
  visualQa: GeneratedSchematicVisualQa;
  artifactCount: number;
}): SchematicProductionQuality {
  return buildProductionQuality([
    {
      id: 'quality:intent',
      name: 'Intent Semantics',
      score: findingsScore(args.intentFindings, []),
      summary: 'Generated validation starts from a valid schematic intent.',
    },
    {
      id: 'quality:netlist',
      name: 'Netlist Parity',
      score: findingsScore(args.netlistFindings, []),
      summary: 'Generated KiCad connectivity must match the schematic intent.',
    },
    {
      id: 'quality:erc',
      name: 'KiCad ERC',
      score: args.ercPassed === undefined ? 70 : args.ercPassed ? 100 : 40,
      summary:
        args.ercPassed === undefined
          ? 'KiCad ERC was not run in this environment.'
          : `KiCad ERC returned ${args.ercFindingCount} finding(s).`,
    },
    {
      id: 'quality:pcb-handoff',
      name: 'PCB Handoff',
      score: args.pcbReadiness.passed ? warningAwareScore(args.pcbReadiness.findings) : 40,
      summary: `${args.pcbReadiness.footprintCoverage.assignedCount}/${args.pcbReadiness.footprintCoverage.productionComponentCount} production component(s) have governed footprints.`,
    },
    {
      id: 'quality:visual-qa',
      name: 'Visual QA',
      score: args.visualQa.passed ? warningAwareScore(args.visualQa.findings) : 30,
      summary: `${args.visualQa.objectCounts.symbols} symbol(s), ${args.visualQa.objectCounts.wires} wire(s), ${args.visualQa.objectCounts.labels} label(s) inspected.`,
    },
    {
      id: 'quality:review-artifacts',
      name: 'Review Artifacts',
      score:
        args.artifactCount >= 6
          ? 100
          : args.artifactCount >= 4
            ? 75
            : coverageScore(args.artifactCount, 4, 0),
      summary: `${args.artifactCount} deterministic review artifact(s), including rendered KiCad exports when available, are recorded in the manifest.`,
    },
  ]);
}

function findingsScore(findings: SchematicIntentFinding[], prefixes: string[]): number {
  const scoped = prefixes.length
    ? findings.filter((finding) => prefixes.some((prefix) => finding.code.startsWith(prefix)))
    : findings;
  return warningAwareScore(scoped);
}

function warningAwareScore(findings: SchematicIntentFinding[]): number {
  const errors = findings.filter((finding) => finding.severity === 'error').length;
  if (errors > 0) return clampScore(40 - (errors - 1) * 10);
  const warnings = findings.filter((finding) => finding.severity === 'warning').length;
  if (warnings > 0) return clampScore(90 - warnings * 5);
  return 100;
}

function coverageScore(present: number, total: number, emptyScore: number): number {
  if (total === 0) return emptyScore;
  return clampScore(Math.round((present / total) * 100));
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

function isTruthyField(fields: Record<string, string>, names: string[]): boolean {
  const entries = Object.entries(fields);
  return names.some((name) => {
    const value = entries.find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
    return value
      ? ['1', 'true', 'yes', 'y', 'dnp', 'exclude', 'excluded'].includes(value.toLowerCase())
      : false;
  });
}
