import { describe, expect, it } from 'vitest';
import type { ProjectSessionManifest } from '@pcb/contracts';
import { ProjectSessionService } from './project-session-service.js';

const summary = '{"schemaVersion":"1.0","project":"controller"}\n';
const summaryHash = 'sha256:1111111111111111111111111111111111111111111111111111111111111111';
const binaryHash = 'sha256:2222222222222222222222222222222222222222222222222222222222222222';
const manifest: ProjectSessionManifest = {
  schemaVersion: '1.0',
  sessionId: 'controller-review',
  project: 'controller',
  sourceRevision: 'rev-1',
  resources: [
    {
      id: 'overview',
      kind: 'summary',
      title: 'Project summary',
      path: 'summary.json',
      mimeType: 'application/json',
      media: 'text',
      sha256: summaryHash,
      bytes: Buffer.byteLength(summary),
      sourceRevision: 'rev-1',
      toolVersion: 'pcb-cli-0.1.0',
    },
    {
      id: 'board-step',
      kind: 'release',
      title: 'Board STEP',
      path: 'board.step',
      mimeType: 'model/step',
      media: 'binary',
      sha256: binaryHash,
      bytes: 100,
      sourceRevision: 'rev-1',
      toolVersion: 'kicad-cli-9.0.7',
    },
  ],
};

function setup(value: unknown = manifest) {
  let stale = false;
  const service = new ProjectSessionService(
    { load: () => Promise.resolve(value) },
    {
      inspect: (path) =>
        Promise.resolve(
          path === 'summary.json'
            ? { bytes: Buffer.byteLength(summary), sha256: stale ? binaryHash : summaryHash }
            : { bytes: 100, sha256: stale ? summaryHash : binaryHash },
        ),
      readText: () =>
        Promise.resolve({
          text: summary,
          bytes: Buffer.byteLength(summary),
          sha256: stale ? binaryHash : summaryHash,
        }),
    },
  );
  return { service, markStale: () => (stale = true) };
}

describe('ProjectSessionService', () => {
  it('publishes a bounded versioned MCP surface', () => {
    const surface = setup().service.surface();
    expect(surface.remoteTransportEnabled).toBe(false);
    expect(surface.binaryPolicy).toBe('metadata-reference-only');
    expect(
      surface.tools.find((item) => item.name === 'export_manufacturing_package'),
    ).toMatchObject({
      effect: 'workspace-write',
    });
  });

  it('opens deterministic sessions and reads verified text resources', async () => {
    const { service } = setup();
    const first = await service.open('session.yaml');
    const second = await service.open('session.yaml');
    expect(second).toEqual(first);
    expect(first.resources.map((item) => item.uri)).toEqual(
      first.resources
        .map((item) => item.uri)
        .slice()
        .sort(),
    );
    await expect(service.read('controller-review', 'summary', 'overview')).resolves.toMatchObject({
      mimeType: 'application/json',
      text: summary,
    });
  });

  it('returns binary metadata references without embedding blobs or paths', async () => {
    const { service } = setup();
    await service.open('session.yaml');
    const result = await service.read('controller-review', 'release', 'board-step');
    expect(result.mimeType).toBe('application/vnd.pcb.safe-reference+json');
    expect(result.text).toContain('"inline": false');
    expect(result.text).not.toContain('board.step');
    expect(result).not.toHaveProperty('blob');
  });

  it('returns stable errors for inactive, invalid, and stale resources', async () => {
    const inactive = setup().service;
    await expect(inactive.read('missing', 'summary', 'overview')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(setup({ sessionId: '../escape' }).service.open('bad.yaml')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    const { service, markStale } = setup();
    await service.open('session.yaml');
    markStale();
    await expect(service.read('controller-review', 'summary', 'overview')).rejects.toMatchObject({
      code: 'ENGINEERING_VALIDATION_FAILED',
    });
  });
});
