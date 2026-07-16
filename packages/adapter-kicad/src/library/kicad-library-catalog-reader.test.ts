import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { AssetReaderPort } from '@pcb/core';
import { KicadLibraryCatalogReader } from './kicad-library-catalog-reader.js';

class FixtureAssets implements AssetReaderPort {
  public readText(path: string): Promise<string> {
    return readFile(path, 'utf8');
  }
  public exists(): Promise<boolean> {
    return Promise.resolve(true);
  }
}

describe('KicadLibraryCatalogReader', () => {
  it('catalogs KiCad symbol pins with stable source identity', async () => {
    const [symbol] = await new KicadLibraryCatalogReader(new FixtureAssets()).readSymbols(
      'fixtures/kicad/9.0/library-good/regulator.kicad_sym',
    );
    expect(symbol).toMatchObject({
      id: 'symbol:REGULATOR',
      libraryId: 'REGULATOR',
      name: 'REGULATOR',
      sourcePath: 'fixtures/kicad/9.0/library-good/regulator.kicad_sym',
    });
    expect(symbol?.sourceHash).toMatch(/^sha256:/);
    expect(
      symbol?.pins.map(({ number, name, electricalType, hidden }) => ({
        number,
        name,
        electricalType,
        hidden,
      })),
    ).toEqual([
      { number: '1', name: 'VIN', electricalType: 'power_in', hidden: false },
      { number: '2', name: 'GND', electricalType: 'power_in', hidden: true },
      { number: '3', name: 'VOUT', electricalType: 'power_out', hidden: false },
    ]);
    expect(symbol?.pins[0]?.geometry).toEqual({
      position: { xMm: -5.08, yMm: 0 },
      angleDeg: 0,
      lengthMm: 2.54,
      connectionPoint: { xMm: -5.08, yMm: 0 },
      graphicEnd: { xMm: -2.54, yMm: 0 },
    });
    expect(symbol?.pins[1]?.geometry).toEqual({
      position: { xMm: 0, yMm: 5.08 },
      angleDeg: 270,
      lengthMm: 2.54,
      connectionPoint: { xMm: 0, yMm: 5.08 },
      graphicEnd: { xMm: 0, yMm: 2.54 },
    });
    expect(symbol?.bounds).toEqual({
      minXmm: -5.08,
      minYmm: 0,
      maxXmm: 5.08,
      maxYmm: 5.08,
      widthMm: 10.16,
      heightMm: 5.08,
    });
  });

  it('catalogs KiCad footprint pads and geometry basics', async () => {
    const [footprint] = await new KicadLibraryCatalogReader(new FixtureAssets()).readFootprints(
      'fixtures/kicad/9.0/library-good/regulator.kicad_mod',
    );
    expect(footprint).toMatchObject({
      id: 'footprint:REGULATOR',
      name: 'REGULATOR',
    });
    expect(footprint?.pads).toHaveLength(3);
    expect(footprint?.pads[0]).toMatchObject({
      number: '1',
      type: 'thru_hole',
      shape: 'circle',
      layers: ['*.Cu', '*.Mask'],
      size: { widthMm: 1.5, heightMm: 1.5 },
      drillMm: 0.8,
    });
  });

  it('returns located failures for malformed libraries', async () => {
    const assets: AssetReaderPort = {
      readText: () => Promise.resolve('(kicad_symbol_lib (symbol "BROKEN"'),
      exists: () => Promise.resolve(true),
    };
    await expect(
      new KicadLibraryCatalogReader(assets).readSymbols('broken.kicad_sym'),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
  });
});
