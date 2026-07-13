import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  MCP_MAX_BINARY_BYTES,
  MCP_MAX_TEXT_BYTES,
  mcpSurfaceSchema,
  mcpToolSurface,
  projectSessionManifestSchema,
  projectSessionSchema,
  type ProjectResourceKind,
  type ProjectSession,
  type ProjectSessionManifest,
} from '@pcb/contracts';
import type { ResourceContentPort } from '../ports/resource-content-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

export class ProjectSessionService {
  private readonly sessions = new Map<string, ProjectSessionManifest>();

  public constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly resources: ResourceContentPort,
  ) {}

  public surface() {
    return mcpSurfaceSchema.parse({
      schemaVersion: '1.0',
      transport: 'stdio',
      remoteTransportEnabled: false,
      tools: mcpToolSurface,
      resourceTemplate: 'pcb://session/{sessionId}/{kind}/{id}',
      prompts: [{ name: 'pcb_engineering_workflow', effect: 'read-only' }],
      maximumTextResourceBytes: MCP_MAX_TEXT_BYTES,
      binaryPolicy: 'metadata-reference-only',
    });
  }

  public async open(manifestPath: string): Promise<ProjectSession> {
    let manifest: ProjectSessionManifest;
    try {
      manifest = projectSessionManifestSchema.parse(await this.documents.load(manifestPath));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Project session manifest is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
    for (const resource of manifest.resources) await this.verify(resource);
    this.sessions.set(manifest.sessionId, manifest);
    return projectSessionSchema.parse({
      schemaVersion: '1.0',
      sessionId: manifest.sessionId,
      project: manifest.project,
      sourceRevision: manifest.sourceRevision,
      resources: manifest.resources
        .map((resource) => ({
          id: resource.id,
          kind: resource.kind,
          title: resource.title,
          mimeType: resource.mimeType,
          media: resource.media,
          sha256: resource.sha256,
          bytes: resource.bytes,
          sourceRevision: resource.sourceRevision,
          toolVersion: resource.toolVersion,
          uri: resourceUri(manifest.sessionId, resource.kind, resource.id),
        }))
        .sort((a, b) => a.uri.localeCompare(b.uri)),
      sessionHash: `sha256:${hash(canonical(manifest))}`,
    });
  }

  public listResources() {
    return [...this.sessions.values()]
      .flatMap((manifest) =>
        manifest.resources.map((resource) => ({
          uri: resourceUri(manifest.sessionId, resource.kind, resource.id),
          name: resource.title,
          mimeType:
            resource.media === 'text'
              ? resource.mimeType
              : 'application/vnd.pcb.safe-reference+json',
          size: resource.media === 'text' ? resource.bytes : undefined,
        })),
      )
      .sort((a, b) => a.uri.localeCompare(b.uri));
  }

  public async read(sessionId: string, kind: string, id: string) {
    const manifest = this.sessions.get(sessionId);
    if (!manifest)
      throw new PcbError(
        'INVALID_REQUEST',
        `Project session ${sessionId} is not active.`,
        'Call open_project_session with a valid workspace manifest first.',
      );
    const resource = manifest.resources.find((item) => item.kind === kind && item.id === id);
    if (!resource)
      throw new PcbError(
        'INVALID_REQUEST',
        `Resource ${kind}/${id} does not exist in session ${sessionId}.`,
      );
    const uri = resourceUri(manifest.sessionId, resource.kind, resource.id);
    if (resource.media === 'binary') {
      await this.verify(resource);
      return {
        uri,
        mimeType: 'application/vnd.pcb.safe-reference+json',
        text: JSON.stringify(
          {
            schemaVersion: '1.0',
            uri,
            mediaType: resource.mimeType,
            sha256: resource.sha256,
            bytes: resource.bytes,
            sourceRevision: resource.sourceRevision,
            toolVersion: resource.toolVersion,
            inline: false,
          },
          null,
          2,
        ),
      };
    }
    const content = await this.resources.readText(resource.path, MCP_MAX_TEXT_BYTES);
    assertCurrent(resource, content);
    return { uri, mimeType: resource.mimeType, text: content.text };
  }

  private async verify(resource: ProjectSessionManifest['resources'][number]) {
    const metadata = await this.resources.inspect(
      resource.path,
      resource.media === 'text' ? MCP_MAX_TEXT_BYTES : MCP_MAX_BINARY_BYTES,
    );
    assertCurrent(resource, metadata);
  }
}

function assertCurrent(
  resource: ProjectSessionManifest['resources'][number],
  actual: { bytes: number; sha256: string },
) {
  if (actual.bytes !== resource.bytes || actual.sha256 !== resource.sha256)
    throw new PcbError(
      'ENGINEERING_VALIDATION_FAILED',
      `Resource ${resource.kind}/${resource.id} is stale or does not match its manifest.`,
      'Regenerate and review the project session manifest.',
    );
}
function resourceUri(sessionId: string, kind: ProjectResourceKind, id: string) {
  return `pcb://session/${sessionId}/${kind}/${id}`;
}
function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
