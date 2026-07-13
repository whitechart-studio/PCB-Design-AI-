import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { parseKicadCheckReport } from './kicad-report-parser.js';

describe('parseKicadCheckReport', () => {
  it('normalizes errors, warnings, exclusions, objects, and provenance', async () => {
    const raw = await readFile('fixtures/kicad/defective/erc-errors/report.json', 'utf8');
    const report = parseKicadCheckReport('erc', '/workspace/controller.kicad_sch', raw);
    expect(report.passed).toBe(false);
    expect(report.counts).toEqual({ total: 3, error: 1, warning: 1, info: 0, excluded: 1 });
    expect(report.findings[0]).toMatchObject({
      code: 'KICAD_POWER_PIN_NOT_DRIVEN',
      sheetPath: '/',
      excluded: false,
    });
    expect(report.findings[0]?.objects?.[0]?.position).toEqual({ x: 10.2, y: 20.4, unit: 'mm' });
    expect(report.findings[2]).toMatchObject({ severity: 'info', excluded: true });
    expect(report.provenance?.kicadVersion).toBe('9.0.7');
  });

  it('rejects malformed and unsupported reports', () => {
    expect(() => parseKicadCheckReport('erc', 'x', '{')).toThrow('malformed JSON');
    expect(() => parseKicadCheckReport('erc', 'x', '{}')).toThrow('supported v1 JSON schema');
  });

  it('normalizes DRC top-level violations and unconnected items', () => {
    const raw = JSON.stringify({
      $schema: 'https://schemas.kicad.org/drc.v1.json',
      coordinate_units: 'mm',
      date: '2026-07-12T13:03:47+0000',
      kicad_version: '9.0.7',
      source: 'board.kicad_pcb',
      violations: [
        {
          description: 'Clearance violation',
          items: [{ description: 'Track', uuid: 'track-1', pos: { x: 1, y: 2 } }],
          severity: 'error',
          type: 'clearance',
        },
      ],
      unconnected_items: [
        {
          description: 'Unconnected pad',
          items: [],
          severity: 'warning',
          type: 'unconnected_items',
        },
      ],
    });
    const report = parseKicadCheckReport('drc', 'board.kicad_pcb', raw);
    expect(report.findings.map((finding) => finding.code)).toEqual([
      'KICAD_CLEARANCE',
      'KICAD_UNCONNECTED_ITEMS',
    ]);
    expect(report.counts).toMatchObject({ error: 1, warning: 1 });
  });

  it('parses the golden DRC variant with layers, rules, categories, and hash provenance', async () => {
    const raw = await readFile('fixtures/kicad/defective/drc-errors/report.json', 'utf8');
    const report = parseKicadCheckReport('drc', 'controller.kicad_pcb', raw, 'warning');
    expect(report.passed).toBe(false);
    expect(report.counts).toEqual({ total: 3, error: 1, warning: 1, info: 0, excluded: 1 });
    expect(report.findings[0]).toMatchObject({
      rule: 'usb_clearance',
      category: 'fabrication',
      layers: ['F.Cu'],
    });
    expect(report.findings[0]?.objects?.[0]).toMatchObject({ layer: 'F.Cu' });
    expect(report.findings[1]).toMatchObject({ category: 'assembly', excluded: true });
    expect(report.provenance).toMatchObject({ parserVersion: '1.0' });
    expect(report.provenance?.reportHash).toMatch(/^sha256:[a-f0-9]{64}$/);
  });
});
