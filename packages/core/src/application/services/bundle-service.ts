import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  bundleDiffReportSchema,
  bundleImpactReportSchema,
  bundlePatternInspectionReportSchema,
  bundleSourceCitationReportSchema,
  bundleUpdateReportSchema,
  knowledgeBundleManifestSchema,
  type BundleChangeItem,
  type BundleDiffReport,
  type BundleImpactReport,
  type BundlePatternInspectionReport,
  type BundlePatternSummary,
  type BundleSourceCitationReport,
  type BundleUpdateReport,
  type InstalledKnowledgeBundle,
  type KnowledgeBundleLockfile,
  type KnowledgeBundleManifest,
  type KnowledgeBundleRegistry,
} from '@pcb/contracts';
import type { BundleStorePort } from '../ports/bundle-store-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

export class BundleService {
  constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly store: BundleStorePort,
  ) {}

  async install(path: string): Promise<InstalledKnowledgeBundle> {
    try {
      const manifest = knowledgeBundleManifestSchema.parse(await this.documents.load(path));
      validateProductionEvidence(manifest);
      return this.store.install(manifest);
    } catch (error) {
      if (error instanceof ZodError) throw bundleParseError(error);
      throw error;
    }
  }

  list(): Promise<KnowledgeBundleRegistry> {
    return this.store.registry();
  }

  async inspect(id: string): Promise<InstalledKnowledgeBundle> {
    const registry = await this.store.registry();
    const bundle = registry.bundles.find((candidate) => candidate.id === id);
    if (!bundle)
      throw new PcbError(
        'INVALID_REQUEST',
        `Unknown knowledge bundle ${id}.`,
        'Install the bundle manifest first or inspect an installed bundle ID.',
      );
    return bundle;
  }

  async inspectPattern(ref: string, patternId: string): Promise<BundlePatternInspectionReport> {
    const bundle = await this.bundleFromRef(ref);
    const pattern = bundle.patterns.find((candidate) => candidate.id === patternId);
    if (!pattern)
      throw new PcbError(
        'INVALID_REQUEST',
        `Unknown bundle pattern ${patternId}.`,
        'Inspect the bundle first or choose a pattern ID from its patterns list.',
      );
    const sourceIds = new Set(bundle.sources.map(({ id }) => id));
    const citedSourceIds = [...new Set(patternSourceIds(pattern))].sort();
    const missingSourceIds = citedSourceIds.filter((sourceId) => !sourceIds.has(sourceId));
    const findings = patternFindings(pattern, missingSourceIds);
    return bundlePatternInspectionReportSchema.parse({
      schemaVersion: '1.0',
      bundle: bundleHeader(bundle),
      pattern,
      citationCoverage: { citedSourceIds, missingSourceIds },
      findings,
    });
  }

  lock(): Promise<KnowledgeBundleLockfile> {
    return this.store.lock();
  }

  async sources(ref: string): Promise<BundleSourceCitationReport> {
    const bundle = await this.bundleFromRef(ref);
    return bundleSourceCitationReportSchema.parse({
      schemaVersion: '1.0',
      bundle: bundleHeader(bundle),
      sources: bundle.sources.map((source) => ({
        ...source,
        contentAddressed: !!source.checksum,
        citedBy: {
          components: bundle.components
            .filter((component) => component.sourceIds.includes(source.id))
            .map(({ id }) => id),
          patterns: bundle.patterns
            .filter((pattern) => patternSourceIds(pattern).includes(source.id))
            .map(({ id }) => id),
          rules: bundle.rules
            .filter((rule) => rule.sourceIds.includes(source.id))
            .map(({ id }) => id),
        },
      })),
    });
  }

  async diff(oldRef: string, newRef: string): Promise<BundleDiffReport> {
    return diffBundles(await this.bundleFromRef(oldRef), await this.bundleFromRef(newRef));
  }

  async update(path: string, approved = false): Promise<BundleUpdateReport> {
    try {
      const manifest = knowledgeBundleManifestSchema.parse(await this.documents.load(path));
      validateProductionEvidence(manifest);
      const registry = await this.store.registry();
      const previous = latestBundle(registry.bundles.filter((bundle) => bundle.id === manifest.id));
      const diff = diffBundles(previous ?? emptyInstalled(manifest.id), manifest);
      const installedBundle = approved ? await this.store.install(manifest) : undefined;
      return bundleUpdateReportSchema.parse({
        schemaVersion: '1.0',
        approved,
        installed: !!installedBundle,
        diff,
        ...(installedBundle ? { installedBundle } : {}),
      });
    } catch (error) {
      if (error instanceof ZodError) throw bundleParseError(error);
      throw error;
    }
  }

  async impact(ref: string, projectPath?: string): Promise<BundleImpactReport> {
    const bundle = await this.bundleFromRef(ref);
    const project = projectPath ? await this.documents.load(projectPath) : undefined;
    const projectIds = new Set(project ? collectStrings(project) : []);
    const affectedComponentIds = bundle.components
      .filter((component) => projectIds.has(component.id))
      .map(({ id }) => id);
    const affectedPatternIds = bundle.patterns
      .filter(
        (pattern) => projectIds.has(pattern.id) || projectIds.has(pattern.id.split(':').at(-1)!),
      )
      .map(({ id }) => id);
    const citedSourceIds = [
      ...affectedComponentIds.flatMap(
        (componentId) =>
          bundle.components.find((component) => component.id === componentId)?.sourceIds ?? [],
      ),
      ...affectedPatternIds.flatMap(
        (patternId) => bundle.patterns.find((pattern) => pattern.id === patternId)?.sourceIds ?? [],
      ),
    ];
    const findings = [];
    if (!projectPath)
      findings.push({
        code: 'BUNDLE_IMPACT_PROJECT_NOT_PROVIDED',
        severity: 'warning' as const,
        message: 'Impact analysis was run without a project or intent document.',
        remediation: 'Pass --project with a SchematicIntent, bundle lockfile, or project manifest.',
      });
    if (projectPath && affectedComponentIds.length === 0 && affectedPatternIds.length === 0)
      findings.push({
        code: 'BUNDLE_IMPACT_NO_REFERENCES_FOUND',
        severity: 'info' as const,
        message:
          'No component or pattern references from this bundle were found in the project document.',
        remediation:
          'Confirm the project references bundle component IDs or pattern IDs when impact tracing is required.',
      });
    return bundleImpactReportSchema.parse({
      schemaVersion: '1.0',
      bundle: bundleHeader(bundle),
      ...(projectPath ? { projectPath } : {}),
      affectedComponentIds,
      affectedPatternIds,
      affectedSourceIds: [...new Set(citedSourceIds)].sort(),
      affectedIntentIds: [...projectIds].filter((id) => id.startsWith('intent:')).sort(),
      findings,
    });
  }

  private async bundleFromRef(ref: string): Promise<InstalledKnowledgeBundle> {
    const registry = await this.store.registry();
    const parsed = parseBundleRef(ref);
    const matches = registry.bundles.filter((bundle) => bundle.id === parsed.id);
    const bundle = parsed.version
      ? matches.find((candidate) => candidate.version === parsed.version)
      : latestBundle(matches);
    if (!bundle)
      throw new PcbError(
        'INVALID_REQUEST',
        `Unknown bundle reference ${ref}.`,
        'Install the bundle/version first or use an installed bundle ID.',
      );
    return bundle;
  }
}

function bundleParseError(error: ZodError): PcbError {
  return new PcbError(
    'INVALID_REQUEST',
    `Bundle manifest is invalid: ${error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join('; ')}`,
    'Correct the bundle manifest fields and retry.',
    { cause: error },
  );
}

function validateProductionEvidence(manifest: KnowledgeBundleManifest): void {
  const sourceIds = new Set(manifest.sources.map(({ id }) => id));
  const citedIds = [
    ...manifest.components.flatMap((component) => component.sourceIds),
    ...manifest.components.flatMap((component) =>
      component.supportCircuits.flatMap((supportCircuit) => supportCircuit.sourceIds),
    ),
    ...manifest.components.flatMap((component) =>
      component.layoutCautions.flatMap((layoutCaution) => layoutCaution.sourceIds),
    ),
    ...manifest.patterns.flatMap(patternSourceIds),
    ...manifest.rules.flatMap((rule) => rule.sourceIds),
    ...manifest.changelog.flatMap((entry) => entry.sourceIds),
  ];
  const missingSourceIds = [...new Set(citedIds.filter((sourceId) => !sourceIds.has(sourceId)))];
  if (missingSourceIds.length > 0)
    throw new PcbError(
      'ENGINEERING_VALIDATION_FAILED',
      `Bundle cites unknown source IDs: ${missingSourceIds.join(', ')}.`,
      'Add governed source records before installing or updating the bundle.',
    );
  const productionRequested =
    manifest.trustState === 'production-approved' ||
    manifest.sources.some(({ trustState }) => trustState === 'production-approved') ||
    manifest.components.some(({ trustState }) => trustState === 'production-approved') ||
    manifest.patterns.some(({ trustState }) => trustState === 'production-approved') ||
    manifest.rules.some(({ trustState }) => trustState === 'production-approved');
  const missingChecksums = manifest.sources
    .filter((source) => !source.checksum)
    .map(({ id }) => id);
  if (productionRequested && missingChecksums.length > 0)
    throw new PcbError(
      'ENGINEERING_VALIDATION_FAILED',
      `Production-approved bundle evidence must be content-addressed; missing checksums for ${missingChecksums.join(', ')}.`,
      'Add source checksums or lower the trust state until evidence is governed.',
    );
}

function patternSourceIds(pattern: BundlePatternSummary): string[] {
  return [
    ...(pattern.sourceIds ?? []),
    ...(pattern.requiredSymbols ?? []).flatMap((symbol) => symbol.sourceIds ?? []),
    ...(pattern.requiredNets ?? []).flatMap((net) => net.sourceIds ?? []),
    ...(pattern.generatedComponents ?? []).flatMap((component) => component.sourceIds ?? []),
    ...(pattern.placementHints ?? []).flatMap((hint) => hint.sourceIds ?? []),
    ...(pattern.validationRules ?? []).flatMap((rule) => rule.sourceIds ?? []),
  ];
}

function patternFindings(pattern: BundlePatternSummary, missingSourceIds: string[]) {
  const findings = [];
  if ((pattern.sourceIds ?? []).length === 0)
    findings.push({
      code: 'BUNDLE_PATTERN_MISSING_TOP_LEVEL_CITATION',
      severity: 'warning' as const,
      message: `Pattern ${pattern.id} has no top-level source citation.`,
      remediation:
        'Cite at least one datasheet, application note, EVM guide, or reference design source.',
    });
  if (missingSourceIds.length > 0)
    findings.push({
      code: 'BUNDLE_PATTERN_MISSING_SOURCE_RECORD',
      severity: 'error' as const,
      message: `Pattern ${pattern.id} cites unknown source IDs: ${missingSourceIds.join(', ')}.`,
      remediation: 'Add governed source records for every pattern citation before drafting.',
    });
  if (pattern.trustState === 'deprecated' || pattern.trustState === 'revoked')
    findings.push({
      code: 'BUNDLE_PATTERN_STALE_OR_REVOKED',
      severity: pattern.trustState === 'revoked' ? ('error' as const) : ('warning' as const),
      message: `Pattern ${pattern.id} is ${pattern.trustState}.`,
      remediation: 'Use a reviewed or production-approved bundle version for new schematics.',
    });
  if ((pattern.requiredSymbols ?? []).length === 0)
    findings.push({
      code: 'BUNDLE_PATTERN_NO_REQUIRED_SYMBOLS',
      severity: 'warning' as const,
      message: `Pattern ${pattern.id} does not declare required symbol roles.`,
      remediation:
        'Add role-based symbol requirements so agents can check the schematic knowledge base.',
    });
  if ((pattern.validationRules ?? []).length === 0)
    findings.push({
      code: 'BUNDLE_PATTERN_NO_VALIDATION_RULES',
      severity: 'warning' as const,
      message: `Pattern ${pattern.id} does not declare validation rules.`,
      remediation: 'Add ERC, connectivity, value, or layout validation rules with citations.',
    });
  return findings.sort((left, right) => left.code.localeCompare(right.code));
}

function diffBundles(
  oldBundle: InstalledKnowledgeBundle | KnowledgeBundleManifest,
  newBundle: InstalledKnowledgeBundle | KnowledgeBundleManifest,
): BundleDiffReport {
  const changes = {
    sources: diffCollection(oldBundle.sources, newBundle.sources, isBreakingSourceChange),
    components: diffCollection(oldBundle.components, newBundle.components, isBreakingTrustChange),
    patterns: diffCollection(oldBundle.patterns, newBundle.patterns, isBreakingTrustChange),
    rules: diffCollection(oldBundle.rules, newBundle.rules, isBreakingTrustChange),
  };
  const breaking = Object.values(changes).some((items) => items.some((item) => item.breaking));
  const findings = breaking
    ? [
        {
          code: 'BUNDLE_DIFF_BREAKING_CHANGE',
          severity: 'warning' as const,
          message:
            'Bundle update includes removals, revoked/deprecated trust, or source checksum changes.',
          remediation:
            'Run bundle impact and require explicit engineering approval before promotion.',
        },
      ]
    : [];
  return bundleDiffReportSchema.parse({
    schemaVersion: '1.0',
    oldBundle: bundleHeader(oldBundle),
    newBundle: bundleHeader(newBundle),
    breaking,
    changes,
    findings,
  });
}

function diffCollection<T extends { id: string }>(
  oldItems: T[],
  newItems: T[],
  breakingChange: (oldItem: T, newItem: T) => boolean,
): BundleChangeItem[] {
  const oldMap = new Map(oldItems.map((item) => [item.id, item]));
  const newMap = new Map(newItems.map((item) => [item.id, item]));
  const ids = [...new Set([...oldMap.keys(), ...newMap.keys()])].sort();
  const changes: BundleChangeItem[] = [];
  for (const id of ids) {
    const oldItem = oldMap.get(id);
    const newItem = newMap.get(id);
    if (!oldItem && newItem)
      changes.push({
        id,
        status: 'added',
        breaking: false,
        afterHash: objectHash(newItem),
        summary: `Added ${id}.`,
      });
    if (oldItem && !newItem)
      changes.push({
        id,
        status: 'removed',
        breaking: true,
        beforeHash: objectHash(oldItem),
        summary: `Removed ${id}.`,
      });
    if (!oldItem || !newItem) continue;
    const beforeHash = objectHash(oldItem);
    const afterHash = objectHash(newItem);
    if (beforeHash === afterHash) continue;
    changes.push({
      id,
      status: 'changed',
      breaking: breakingChange(oldItem, newItem),
      beforeHash,
      afterHash,
      summary: `Changed ${id}.`,
    });
  }
  return changes;
}

function isBreakingSourceChange(
  oldSource: KnowledgeBundleManifest['sources'][number],
  newSource: KnowledgeBundleManifest['sources'][number],
): boolean {
  return oldSource.checksum !== newSource.checksum || isBreakingTrustChange(oldSource, newSource);
}

function isBreakingTrustChange(
  oldItem: { trustState?: string },
  newItem: { trustState?: string },
): boolean {
  return (
    oldItem.trustState === 'production-approved' &&
    (newItem.trustState === 'deprecated' || newItem.trustState === 'revoked')
  );
}

function parseBundleRef(ref: string): { id: string; version?: string } {
  const at = ref.lastIndexOf('@');
  if (at <= 0) return { id: ref };
  return { id: ref.slice(0, at), version: ref.slice(at + 1) };
}

function latestBundle(bundles: InstalledKnowledgeBundle[]): InstalledKnowledgeBundle | undefined {
  return [...bundles].sort((left, right) => right.version.localeCompare(left.version))[0];
}

function emptyInstalled(id: string): InstalledKnowledgeBundle {
  return {
    schemaVersion: '1.0',
    id,
    name: id,
    version: 'none',
    description: 'No previously installed bundle.',
    domains: ['unknown'],
    trustState: 'imported',
    sources: [],
    components: [],
    patterns: [],
    rules: [],
    changelog: [],
    installedAt: '1970-01-01T00:00:00.000Z',
    manifestHash: `sha256:${'0'.repeat(64)}`,
  };
}

function bundleHeader(bundle: InstalledKnowledgeBundle | KnowledgeBundleManifest) {
  return {
    id: bundle.id,
    version: bundle.version,
    ...('manifestHash' in bundle ? { manifestHash: bundle.manifestHash } : {}),
  };
}

function objectHash(value: unknown): `sha256:${string}` {
  return `sha256:${hashObject(value)}`;
}

function hashObject(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

function collectStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(collectStrings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(collectStrings);
  return [];
}
