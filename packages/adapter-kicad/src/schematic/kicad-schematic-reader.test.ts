import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { AssetReaderPort } from '@pcb/core';
import { KicadSchematicReader } from './kicad-schematic-reader.js';

class FixtureAssets implements AssetReaderPort {
  public readText(path: string): Promise<string> {
    return readFile(path, 'utf8');
  }
  public exists(): Promise<boolean> {
    return Promise.resolve(true);
  }
}

describe('KicadSchematicReader', () => {
  it('parses hierarchy, symbols, connectivity primitives, and source identity', async () => {
    const result = await new KicadSchematicReader(new FixtureAssets()).read(
      'fixtures/kicad/9.0/hierarchical-schematic/controller.kicad_sch',
    );
    expect(result.kicadVersion).toBe('20250114');
    expect(result.sheets.map((sheet) => sheet.name)).toEqual(['controller.kicad_sch', 'Power']);
    expect(result.symbols.map((symbol) => symbol.reference)).toEqual(['R1', 'J1']);
    expect(result.wires).toHaveLength(2);
    expect(result.labels.map((label) => label.name)).toEqual(['I2C_SCL', 'GND']);
    expect(result.sourceHash).toMatch(/^sha256:/);
    expect(result.diagnostics).toEqual([]);
  });

  it('accepts the KiCad-conformant empty schematic fixture', async () => {
    const result = await new KicadSchematicReader(new FixtureAssets()).read(
      'fixtures/kicad/9.0/hierarchical-schematic/conformance.kicad_sch',
    );
    expect(result.symbols).toEqual([]);
    expect(result.sheets).toHaveLength(1);
  });

  it('extracts drawing-sheet metadata and reports unsupported constructs', async () => {
    const assets: AssetReaderPort = {
      readText: () =>
        Promise.resolve(`(kicad_sch
          (version 20250114)
          (uuid "root")
          (paper "A3")
          (title_block
            (title "Gate driver")
            (date "2026-07-16")
            (rev "A")
            (company "WhiteChart Studio")
            (comment 1 "Reference fixture"))
          (bus (pts (xy 10 10) (xy 20 10))))`),
      exists: () => Promise.resolve(true),
    };
    const result = await new KicadSchematicReader(assets).read('reference.kicad_sch');
    expect(result.drawingSheet).toEqual({
      paper: 'A3',
      title: 'Gate driver',
      date: '2026-07-16',
      revision: 'A',
      company: 'WhiteChart Studio',
      comments: ['Reference fixture'],
    });
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: 'SCH_UNSUPPORTED_CONSTRUCT',
        severity: 'warning',
      }),
    ]);
  });

  it('returns located failures for malformed syntax', async () => {
    const assets: AssetReaderPort = {
      readText: () => Promise.resolve('(kicad_sch\n (version 1)'),
      exists: () => Promise.resolve(true),
    };
    await expect(new KicadSchematicReader(assets).read('broken.kicad_sch')).rejects.toMatchObject({
      code: 'ENGINEERING_VALIDATION_FAILED',
    });
  });
});
