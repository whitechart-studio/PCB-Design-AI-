import { createHash } from 'node:crypto';
import {
  revisionDiffReportSchema,
  type BoardReadModel,
  type NormalizedNetlist,
  type RevisionDiffChange,
  type RevisionDiffReport,
  type SchematicReadModel,
} from '@pcb/contracts';
import type { BoardReaderPort } from '../ports/board-reader-port.js';
import type { SchematicReaderPort } from '../ports/schematic-reader-port.js';

type DiffKind = 'schematic' | 'board';

export type RevisionDiffRequest = {
  beforePath: string;
  afterPath: string;
  kind: DiffKind;
  actor?: string;
  correlationId?: string;
  idempotencyKey?: string;
  token?: string;
};

export class RevisionDiffService {
  public constructor(
    private readonly schematicReader: SchematicReaderPort,
    private readonly boardReader: BoardReaderPort,
    private readonly toolVersion = '0.1.0',
  ) {}

  public async diff(request: RevisionDiffRequest): Promise<RevisionDiffReport> {
    const source =
      request.kind === 'schematic'
        ? await this.schematicDiff(request.beforePath, request.afterPath)
        : await this.boardDiff(request.beforePath, request.afterPath);
    const changes = source.changes.sort((left, right) =>
      `${left.domain}:${left.matchKey}:${left.status}`.localeCompare(
        `${right.domain}:${right.matchKey}:${right.status}`,
      ),
    );
    const summary = {
      added: changes.filter((change) => change.status === 'added').length,
      removed: changes.filter((change) => change.status === 'removed').length,
      changed: changes.filter((change) => change.status === 'changed').length,
      breaking: changes.filter((change) => change.severity === 'error').length,
    };
    const jsonSummaryHash = fingerprint({ kind: request.kind, summary, changes });
    const visualSummary = renderVisualSummary(
      request.kind,
      request.beforePath,
      request.afterPath,
      summary,
      changes,
    );
    const visualSummaryHash = fingerprint(visualSummary);
    const idempotencyKey =
      request.idempotencyKey ??
      stableId(
        'idem',
        request.kind,
        request.beforePath,
        request.afterPath,
        source.beforeHash,
        source.afterHash,
      );
    const auditWithoutHash = {
      schemaVersion: '1.0' as const,
      eventId: stableId('audit', idempotencyKey),
      operation: 'revision-diff' as const,
      actor: request.actor ?? 'unknown-agent',
      idempotencyKey,
      correlationId: request.correlationId ?? stableId('corr', idempotencyKey),
      redactedRequest: redactRequest(request),
      sourceFingerprints: { before: source.beforeHash, after: source.afterHash },
      toolVersion: this.toolVersion,
    };
    return revisionDiffReportSchema.parse({
      schemaVersion: '1.0',
      kind: request.kind,
      beforePath: request.beforePath,
      afterPath: request.afterPath,
      beforeFingerprint: source.beforeHash,
      afterFingerprint: source.afterHash,
      summary,
      changes,
      jsonSummaryHash,
      visualSummaryHash,
      summariesAgree: summary.added + summary.removed + summary.changed === changes.length,
      audit: {
        ...auditWithoutHash,
        eventHash: fingerprint(auditWithoutHash),
      },
    });
  }

  private async schematicDiff(beforePath: string, afterPath: string) {
    const before = await this.schematicReader.read(beforePath);
    const after = await this.schematicReader.read(afterPath);
    return {
      beforeHash: before.sourceHash,
      afterHash: after.sourceHash,
      changes: [
        ...diffCollection(
          'schematic-component',
          schematicComponents(before),
          schematicComponents(after),
          (beforeItem, afterItem) =>
            field(beforeItem.value, 'libraryId') !== field(afterItem.value, 'libraryId'),
        ),
        ...diffCollection(
          'schematic-net',
          schematicNets(before),
          schematicNets(after),
          (beforeItem, afterItem) =>
            JSON.stringify(field(beforeItem.value, 'endpoints')) !==
            JSON.stringify(field(afterItem.value, 'endpoints')),
        ),
      ],
    };
  }

  private async boardDiff(beforePath: string, afterPath: string) {
    const before = await this.boardReader.read(beforePath);
    const after = await this.boardReader.read(afterPath);
    return {
      beforeHash: before.sourceHash,
      afterHash: after.sourceHash,
      changes: [
        ...diffCollection(
          'board-footprint',
          boardFootprints(before),
          boardFootprints(after),
          (beforeItem, afterItem) =>
            field(beforeItem.value, 'libraryId') !== field(afterItem.value, 'libraryId'),
        ),
        ...diffCollection('board-net', boardNets(before), boardNets(after), () => false),
        ...diffCollection('board-routing', boardRouting(before), boardRouting(after), () => false),
        ...diffCollection('board-zone', boardZones(before), boardZones(after), () => false),
        ...diffCollection(
          'board-geometry',
          boardGeometry(before),
          boardGeometry(after),
          () => false,
        ),
        ...diffCollection('board-rule', boardRules(before), boardRules(after), () => false),
      ],
    };
  }
}

type DiffObject = {
  key: string;
  summary: string;
  evidence: string[];
  value: unknown;
};

function schematicComponents(model: SchematicReadModel): DiffObject[] {
  return model.symbols.map((symbol) => ({
    key: symbol.reference,
    summary: `${symbol.reference} ${symbol.value} (${symbol.libraryId})`,
    evidence: [symbol.source.path, symbol.source.uuid],
    value: {
      reference: symbol.reference,
      value: symbol.value,
      libraryId: symbol.libraryId,
      pinCount: symbol.pins.length,
    },
  }));
}

function schematicNets(model: SchematicReadModel): DiffObject[] {
  return normalizedNetlist(model).nets.map((net) => ({
    key: net.name,
    summary: `${net.name} endpoints ${net.endpoints.map((endpoint) => `${endpoint.reference}.${endpoint.pinNumber}`).join(', ')}`,
    evidence: net.wireIds,
    value: {
      name: net.name,
      endpoints: net.endpoints.map((endpoint) => `${endpoint.reference}.${endpoint.pinNumber}`),
    },
  }));
}

function boardFootprints(model: BoardReadModel): DiffObject[] {
  return model.footprints.map((footprint) => ({
    key: footprint.reference || footprint.id,
    summary: `${footprint.reference || footprint.id} ${footprint.value} (${footprint.libraryId})`,
    evidence: [footprint.source.path, footprint.source.uuid],
    value: {
      reference: footprint.reference,
      value: footprint.value,
      libraryId: footprint.libraryId,
      layer: footprint.layer,
      x: round(footprint.position.x),
      y: round(footprint.position.y),
      rotationDeg: footprint.rotationDeg ?? 0,
    },
  }));
}

function boardNets(model: BoardReadModel): DiffObject[] {
  return model.nets.map((net) => ({
    key: net.name,
    summary: `Net ${net.name}`,
    evidence: [`net:${net.id}`],
    value: net,
  }));
}

function boardRouting(model: BoardReadModel): DiffObject[] {
  return [
    ...model.tracks.map((track) => ({
      key: `track:${track.layer}:${track.netId}:${round(track.start.x)},${round(track.start.y)}:${round(track.end.x)},${round(track.end.y)}`,
      summary: `Track ${track.layer} net ${track.netId}`,
      evidence: [track.source.path, track.source.uuid],
      value: track,
    })),
    ...model.vias.map((via) => ({
      key: `via:${via.netId}:${round(via.position.x)},${round(via.position.y)}`,
      summary: `Via net ${via.netId}`,
      evidence: [via.source.path, via.source.uuid],
      value: via,
    })),
  ];
}

function boardZones(model: BoardReadModel): DiffObject[] {
  return model.zones.map((zone) => ({
    key: `${zone.netName}:${zone.layers.join(',')}:${zone.keepout}`,
    summary: `Zone ${zone.netName} on ${zone.layers.join(',')}`,
    evidence: [zone.source.path, zone.source.uuid],
    value: zone,
  }));
}

function boardGeometry(model: BoardReadModel): DiffObject[] {
  return model.graphics.map((graphic) => ({
    key: `${graphic.kind}:${graphic.layer}:${graphic.points.map((point) => `${round(point.x)},${round(point.y)}`).join(';')}`,
    summary: `${graphic.kind} on ${graphic.layer}`,
    evidence: [graphic.source.path, graphic.source.uuid],
    value: graphic,
  }));
}

function boardRules(model: BoardReadModel): DiffObject[] {
  return model.rules.netClasses.map((netClass) => ({
    key: netClass.name,
    summary: `Net class ${netClass.name}`,
    evidence: [`netclass:${netClass.name}`],
    value: netClass,
  }));
}

function diffCollection(
  domain: RevisionDiffChange['domain'],
  beforeItems: DiffObject[],
  afterItems: DiffObject[],
  breakingChange: (beforeItem: DiffObject, afterItem: DiffObject) => boolean,
): RevisionDiffChange[] {
  const before = new Map(beforeItems.map((item) => [item.key, item]));
  const after = new Map(afterItems.map((item) => [item.key, item]));
  const changes: RevisionDiffChange[] = [];
  for (const key of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const beforeItem = before.get(key);
    const afterItem = after.get(key);
    if (!beforeItem && afterItem) {
      changes.push(
        change(
          domain,
          'added',
          key,
          afterItem.summary,
          undefined,
          stableHash(afterItem.value),
          afterItem.evidence,
        ),
      );
      continue;
    }
    if (beforeItem && !afterItem) {
      changes.push(
        change(
          domain,
          'removed',
          key,
          beforeItem.summary,
          stableHash(beforeItem.value),
          undefined,
          beforeItem.evidence,
          'error',
        ),
      );
      continue;
    }
    if (!beforeItem || !afterItem) continue;
    const beforeHash = stableHash(beforeItem.value);
    const afterHash = stableHash(afterItem.value);
    if (beforeHash === afterHash) continue;
    changes.push(
      change(
        domain,
        'changed',
        key,
        `${beforeItem.summary} -> ${afterItem.summary}`,
        beforeHash,
        afterHash,
        [...new Set([...beforeItem.evidence, ...afterItem.evidence])].sort(),
        breakingChange(beforeItem, afterItem) ? 'error' : 'warning',
      ),
    );
  }
  return changes;
}

function change(
  domain: RevisionDiffChange['domain'],
  status: RevisionDiffChange['status'],
  matchKey: string,
  summary: string,
  beforeHash: `sha256:${string}` | undefined,
  afterHash: `sha256:${string}` | undefined,
  evidence: string[],
  severity: RevisionDiffChange['severity'] = 'info',
): RevisionDiffChange {
  return {
    id: stableId('change', domain, status, matchKey),
    domain,
    status,
    severity,
    matchKey,
    ...(beforeHash ? { beforeHash } : {}),
    ...(afterHash ? { afterHash } : {}),
    summary,
    evidence,
  };
}

function normalizedNetlist(model: SchematicReadModel): NormalizedNetlist {
  const nets = new Map<string, Set<string>>();
  for (const label of model.labels) {
    const endpoints = nets.get(label.name) ?? new Set<string>();
    for (const symbol of model.symbols)
      for (const pin of symbol.pins)
        if (pin.position && samePoint(pin.position, label.position))
          endpoints.add(`${symbol.reference}.${pin.number}`);
    nets.set(label.name, endpoints);
  }
  return {
    schemaVersion: '1.0',
    sourcePath: model.sourcePath,
    sourceHash: model.sourceHash,
    nets: [...nets]
      .map(([name, endpoints]) => ({
        id: stableId('net', name),
        name,
        aliases: [name],
        endpoints: [...endpoints].sort().map((endpoint) => {
          const [reference, pinNumber] = endpoint.split('.');
          return {
            symbolId: reference ?? endpoint,
            reference: reference ?? endpoint,
            pinNumber: pinNumber ?? '',
            pinName: '',
            electricalType: '',
          };
        }),
        wireIds: model.wires.map((wire) => wire.id).sort(),
      }))
      .sort((left, right) => left.name.localeCompare(right.name)),
    unconnectedPins: [],
    diagnostics: model.diagnostics.filter(
      (diagnostic) => diagnostic.severity !== 'info',
    ) as NormalizedNetlist['diagnostics'],
  };
}

function redactRequest(request: RevisionDiffRequest): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(request)
      .filter(([key]) => key !== 'token')
      .map(([key, value]) => [key, /token|secret|password/i.test(key) ? '[REDACTED]' : value]),
  );
}

function renderVisualSummary(
  kind: DiffKind,
  beforePath: string,
  afterPath: string,
  summary: RevisionDiffReport['summary'],
  changes: RevisionDiffChange[],
): string {
  return [
    `kind=${kind}`,
    `before=${beforePath}`,
    `after=${afterPath}`,
    `added=${summary.added}`,
    `removed=${summary.removed}`,
    `changed=${summary.changed}`,
    `breaking=${summary.breaking}`,
    ...changes.map((item) => `${item.domain}:${item.status}:${item.matchKey}`),
  ].join('\n');
}

function stableHash(value: unknown): `sha256:${string}` {
  return fingerprint(value);
}

function field(value: unknown, key: string): unknown {
  return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
}

function fingerprint(value: unknown): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(stableJson(value)).digest('hex')}`;
}

function stableId(prefix: string, ...parts: string[]): string {
  return `${prefix}:${createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 24)}`;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

function samePoint(left: { x: number; y: number }, right: { x: number; y: number }): boolean {
  return round(left.x) === round(right.x) && round(left.y) === round(right.y);
}

function round(value: number): number {
  return Number(value.toFixed(6));
}
