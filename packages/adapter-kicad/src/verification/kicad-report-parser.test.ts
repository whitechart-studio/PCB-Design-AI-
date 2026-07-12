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
});
