import { describe, expect, it, vi } from 'vitest';
import type { BoardReadModel, ManufacturingExportManifest } from '@pcb/contracts';
import { ManufacturingExportService } from './manufacturing-export-service.js';

const board = { sourcePath: 'board.kicad_pcb' } as BoardReadModel;
const policy = {
  schemaVersion: '1.0',
  name: 'test',
  requiredArtifacts: ['bom'],
  gerber: { layers: ['F.Cu'], useProtelExtensions: false },
  drill: { units: 'mm', zeroSuppression: 'decimal' },
  placement: { rotationConvention: 'counter-clockwise-degrees-viewed-from-top' },
  procurement: [],
  failOnMissingProcurement: true,
};
const manifest: ManufacturingExportManifest = {
  schemaVersion: '1.0',
  policy: 'test',
  source: { boardPath: 'board.kicad_pcb', boardHash: `sha256:${'a'.repeat(64)}` },
  tool: { name: 'kicad-cli', version: '9.0.7' },
  settings: {
    units: 'mm',
    zeroSuppression: 'decimal',
    gerberLayers: ['F.Cu'],
    volatileMetadata: 'canonical-epoch',
  },
  outputDirectory: 'artifacts/release',
  artifacts: [
    {
      kind: 'bom',
      path: 'bom.csv',
      sha256: `sha256:${'b'.repeat(64)}`,
      bytes: 10,
      mediaType: 'text/csv',
      validator: 'bom-v1',
    },
  ],
  findings: [],
  passed: true,
  manifestHash: `sha256:${'c'.repeat(64)}`,
};

describe('ManufacturingExportService', () => {
  it('loads a governed policy and delegates normalized inputs', async () => {
    const exportPackage = vi.fn(() => Promise.resolve(manifest));
    const service = new ManufacturingExportService(
      { read: () => Promise.resolve(board) },
      { load: () => Promise.resolve(policy) },
      { exportPackage },
    );
    await expect(
      service.export('board.kicad_pcb', 'policy.yaml', 'artifacts/release'),
    ).resolves.toEqual(manifest);
    expect(exportPackage).toHaveBeenCalledWith(
      expect.objectContaining({
        boardPath: 'board.kicad_pcb',
        outputDirectory: 'artifacts/release',
        board,
      }),
    );
  });

  it('rejects malformed policy before invoking the exporter', async () => {
    const exportPackage = vi.fn();
    const service = new ManufacturingExportService(
      { read: () => Promise.resolve(board) },
      { load: () => Promise.resolve({ name: '' }) },
      { exportPackage },
    );
    await expect(
      service.export('board.kicad_pcb', 'bad.yaml', 'artifacts/release'),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(exportPackage).not.toHaveBeenCalled();
  });

  it('rejects ambiguous duplicate policy entries', async () => {
    const exportPackage = vi.fn();
    const service = new ManufacturingExportService(
      { read: () => Promise.resolve(board) },
      { load: () => Promise.resolve({ ...policy, requiredArtifacts: ['bom', 'bom'] }) },
      { exportPackage },
    );
    await expect(
      service.export('board.kicad_pcb', 'duplicate.yaml', 'artifacts/release'),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(exportPackage).not.toHaveBeenCalled();
  });
});
