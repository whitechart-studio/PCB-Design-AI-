import { readFile, access } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import type { AssetReaderPort } from '../ports/asset-reader-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { LibraryValidationService } from './library-validation-service.js';

class FixtureReader implements StructuredDocumentPort, AssetReaderPort {
  async load(path: string): Promise<unknown> {
    const document = parseDocument(await readFile(path, 'utf8'));
    return document.toJSON() as unknown;
  }
  readText(path: string) {
    return readFile(path, 'utf8');
  }
  async exists(path: string) {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  }
}
describe('LibraryValidationService', () => {
  it('passes a known-good symbol, footprint, mapping, and 3D model', async () => {
    const reader = new FixtureReader();
    const report = await new LibraryValidationService(reader, reader).validate(
      'fixtures/kicad/9.0/library-good/asset.yaml',
    );
    expect(report.passed).toBe(true);
    expect(report.findings).toEqual([]);
    expect(report.alignment).toMatchObject({ withinTolerance: true, deltaWidthMm: 0 });
  });
  it('returns stable object findings and honors only approved waivers', async () => {
    const reader = new FixtureReader();
    const report = await new LibraryValidationService(reader, reader).validate(
      'fixtures/kicad/defective/library-bad/asset.yaml',
    );
    expect(report.passed).toBe(false);
    expect(report.findings.find(({ code }) => code === 'LIB_SYMBOL_PIN_NAME')).toMatchObject({
      waived: true,
    });
    expect(
      report.findings.find(({ code }) => code === 'LIB_SYMBOL_DATASHEET_MISMATCH'),
    ).toMatchObject({ severity: 'error' });
    expect(
      report.findings.find(({ code }) => code === 'LIB_FOOTPRINT_DRILL_OVERSIZE')?.location
        .objectId,
    ).toBe('1');
    expect(
      report.findings.find(({ code }) => code === 'LIB_PAD_MAPPING_MISSING')?.location.objectId,
    ).toBe('3');
    expect(report.findings.some(({ code }) => code === 'LIB_MODEL_ALIGNMENT_TOLERANCE')).toBe(true);
  });
});
