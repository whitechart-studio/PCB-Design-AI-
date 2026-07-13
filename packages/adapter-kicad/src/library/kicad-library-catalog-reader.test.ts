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
      symbol?.pins.map(({ number, name, electricalType }) => ({ number, name, electricalType })),
    ).toEqual([
      { number: '1', name: 'VIN', electricalType: 'power_in' },
      { number: '2', name: 'GND', electricalType: 'power_in' },
      { number: '3', name: 'VOUT', electricalType: 'power_out' },
    ]);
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
