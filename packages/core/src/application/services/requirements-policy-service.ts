import {
  designSpecificationSchema,
  effectivePolicySchema,
  policyProfileSchema,
  type EffectivePolicy,
} from '@pcb/contracts';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

export class RequirementsPolicyService {
  constructor(private readonly documents: StructuredDocumentPort) {}

  async validateSpecification(path: string) {
    return parseInput(designSpecificationSchema, await this.documents.load(path), 'specification');
  }

  async resolvePolicy(paths: readonly string[]): Promise<EffectivePolicy> {
    if (paths.length === 0)
      throw new PcbError('INVALID_REQUEST', 'At least one policy profile is required.');
    const profiles = await Promise.all(
      paths.map(async (path) =>
        parseInput(policyProfileSchema, await this.documents.load(path), `policy profile ${path}`),
      ),
    );
    const ids = profiles.map(({ id }) => id);
    if (new Set(ids).size !== ids.length)
      throw new PcbError('INVALID_REQUEST', 'Policy profile identities must be unique.');
    const ordered = [...profiles].sort(
      (left, right) => right.precedence - left.precedence || left.id.localeCompare(right.id),
    );
    const pathsToSettings = new Map<
      string,
      Array<{
        profile: (typeof profiles)[number];
        setting: (typeof profiles)[number]['settings'][number];
      }>
    >();
    for (const profile of ordered)
      for (const setting of profile.settings)
        pathsToSettings.set(setting.path, [
          ...(pathsToSettings.get(setting.path) ?? []),
          { profile, setting },
        ]);
    const settings: EffectivePolicy['settings'] = {};
    const conflicts: EffectivePolicy['conflicts'] = [];
    const audit: EffectivePolicy['audit'] = [];
    for (const [path, candidates] of [...pathsToSettings].sort(([left], [right]) =>
      left.localeCompare(right),
    )) {
      const precedence = candidates[0]!.profile.precedence;
      const leaders = candidates.filter(({ profile }) => profile.precedence === precedence);
      if (new Set(leaders.map(({ setting }) => stableValue(setting.value))).size > 1) {
        conflicts.push({
          path,
          precedence,
          profileIds: leaders.map(({ profile }) => profile.id),
          values: leaders.map(({ setting }) => setting.value),
          severity: 'error',
          message: `Equal-precedence profiles disagree on ${path}.`,
        });
        for (const { profile } of leaders)
          audit.push({ path, action: 'conflict', profileId: profile.id, precedence });
        continue;
      }
      const winner = leaders[0]!;
      settings[path] = {
        value: winner.setting.value,
        enforcement: winner.setting.enforcement,
        sourceProfileId: winner.profile.id,
        sourceVersion: winner.profile.version,
        precedence,
      };
      audit.push({ path, action: 'selected', profileId: winner.profile.id, precedence });
      for (const { profile } of candidates.slice(leaders.length))
        audit.push({
          path,
          action: 'overridden',
          profileId: profile.id,
          precedence: profile.precedence,
        });
    }
    return effectivePolicySchema.parse({
      schemaVersion: '1.0',
      status: conflicts.length ? 'conflicted' : 'resolved',
      profiles: ordered.map(({ id, version, precedence }) => ({ id, version, precedence })),
      settings,
      conflicts,
      audit,
    });
  }
}

function stableValue(value: unknown): string {
  return JSON.stringify(
    value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value,
  );
}

function parseInput<T>(schema: { parse(value: unknown): T }, value: unknown, label: string): T {
  try {
    return schema.parse(value);
  } catch (error) {
    throw new PcbError(
      'INVALID_REQUEST',
      `Invalid ${label}: ${error instanceof Error ? error.message : String(error)}`,
      'Correct the reported fields and units, then retry.',
      { cause: error },
    );
  }
}
