import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import { approvedPartSchema, promotionRequestSchema, type PromotionEvent } from '@pcb/contracts';
import type { GovernanceStorePort } from '../ports/governance-store-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

const transitions = new Set([
  'vendor>staging',
  'staging>reviewed',
  'reviewed>production-approved',
  'production-approved>deprecated',
  'reviewed>deprecated',
  'staging>deprecated',
]);
export class ComponentGovernanceService {
  constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly store: GovernanceStorePort,
  ) {}
  async inspect(path: string) {
    try {
      return approvedPartSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Component approval record is invalid: ${error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join('; ')}`,
        );
      throw error;
    }
  }
  async promote(input: unknown): Promise<PromotionEvent> {
    const request = parsePromotionRequest(input);
    if (!transitions.has(`${request.from}>${request.to}`))
      throw new PcbError(
        'INVALID_REQUEST',
        `Invalid promotion transition ${request.from} -> ${request.to}.`,
      );
    const registry = await this.store.registry();
    const latest = registry.events.filter(({ assetId }) => assetId === request.assetId).at(-1);
    const changedFingerprint =
      latest &&
      (latest.revision !== request.revision || latest.fingerprint !== request.fingerprint);
    const effectiveState = changedFingerprint ? 'vendor' : (latest?.to ?? 'vendor');
    if (effectiveState !== request.from)
      throw new PcbError('INVALID_REQUEST', `Asset ${request.assetId} is not in ${request.from}.`);
    const previousEventHash = latest?.eventHash ?? null;
    const body = { ...request, previousEventHash };
    const eventHash =
      `sha256:${createHash('sha256').update(JSON.stringify(body)).digest('hex')}` as const;
    const event = { ...body, eventId: `promotion:${eventHash.slice(7, 31)}`, eventHash };
    await this.store.append(event);
    return event;
  }
  async registry() {
    return this.store.registry();
  }
  async eligibility(componentPath: string) {
    const component = await this.inspect(componentPath);
    const registry = await this.store.registry();
    const blockers = [] as Array<{
      code: string;
      assetId: string;
      message: string;
      remediation: string;
    }>;
    for (const asset of Object.values(component.assets)) {
      const latest = registry.events.filter(({ assetId }) => assetId === asset.assetId).at(-1);
      if (
        !latest ||
        latest.to !== 'production-approved' ||
        latest.fingerprint !== asset.fingerprint ||
        latest.revision !== asset.revision
      )
        blockers.push({
          code: 'ASSET_NOT_APPROVED',
          assetId: asset.assetId,
          message: `${asset.assetId} is not approved at revision ${asset.revision}.`,
          remediation: 'Validate and promote the exact asset fingerprint.',
        });
    }
    return {
      schemaVersion: '1.0' as const,
      componentId: component.id,
      eligible: blockers.length === 0,
      blockers,
    };
  }
}

function parsePromotionRequest(input: unknown) {
  try {
    return promotionRequestSchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError)
      throw new PcbError(
        'INVALID_REQUEST',
        `Promotion request is invalid: ${error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join('; ')}`,
      );
    throw error;
  }
}
