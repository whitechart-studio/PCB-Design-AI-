import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { AssetReaderPort } from '@pcb/core';
import { KicadBoardReader } from './kicad-board-reader.js';

const assets: AssetReaderPort = {
  readText: (path) => readFile(path, 'utf8'),
  exists: () => Promise.resolve(true),
};

describe('KicadBoardReader', () => {
  it('parses layers, stack-up, geometry, zones, and source identity', async () => {
    const board = await new KicadBoardReader(assets).read(
      'fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb',
    );
    expect(board.layers.filter((layer) => layer.copper).map((layer) => layer.name)).toEqual([
      'F.Cu',
      'In1.Cu',
      'In2.Cu',
      'B.Cu',
    ]);
    expect(board.stackup.finish).toBe('ENIG');
    expect(
      board.stackup.layers.reduce((sum, layer) => sum + (layer.thicknessMm ?? 0), 0),
    ).toBeCloseTo(1.6);
    expect(board.graphics.filter((graphic) => graphic.layer === 'Edge.Cuts')).toHaveLength(2);
    expect(board.zones[0]).toMatchObject({ keepout: true });
    expect(board.footprints[0]).toMatchObject({ reference: 'H1' });
    expect(board.footprints[0]?.models?.[0]).toMatchObject({
      path: '../library-good/regulator.step',
      scale: { x: 1, y: 1, z: 1 },
    });
    expect(board.footprints[0]?.pads[0]).toMatchObject({ type: 'np_thru_hole', drillMm: 3.2 });
    expect(board.tracks).toHaveLength(2);
    expect(board.vias).toHaveLength(1);
    expect(board.groups[0]?.members).toHaveLength(3);
    expect(board.sourceHash).toMatch(/^sha256:/);
    expect(board.diagnostics).toEqual([]);
  });

  it('rejects malformed board syntax with an engineering error', async () => {
    const malformed: AssetReaderPort = {
      readText: () => Promise.resolve('(kicad_pcb'),
      exists: () => Promise.resolve(true),
    };
    await expect(new KicadBoardReader(malformed).read('broken.kicad_pcb')).rejects.toMatchObject({
      code: 'ENGINEERING_VALIDATION_FAILED',
    });
  });

  it('retains safe defaults and reports unsupported constructs without silent loss', async () => {
    const text = `(kicad_pcb
      (version 1)
      (general (thickness 1.2))
      (layers (0 "F.Cu" signal) (bad))
      (net 0 "") (net bad)
      (footprint "" (pad))
      (segment)
      (via)
      (zone (layer "F.Cu") (polygon (pts (xy 0 0) (xy 1 0) (xy 1 1))))
      (gr_arc (start 0 0) (mid 1 1) (end 2 0) (layer "Edge.Cuts"))
      (gr_poly (pts (xy 0 0) (xy 1 0) (xy 0 1)) (layer "Dwgs.User"))
      (dimension (type aligned) (layer "Dwgs.User") (pts (xy 0 0) (xy 1 0)))
      (mystery_feature yes))`;
    const reader = new KicadBoardReader({
      readText: () => Promise.resolve(text),
      exists: () => Promise.resolve(true),
    });
    const board = await reader.read('minimal.kicad_pcb');
    expect(board.footprints[0]).toMatchObject({ reference: '', value: '', layer: '' });
    expect(board.tracks[0]).toMatchObject({ widthMm: 0.001, netId: 0 });
    expect(board.vias[0]).toMatchObject({ sizeMm: 0.001, drillMm: 0.001, layers: [] });
    expect(board.graphics.map((graphic) => graphic.kind)).toEqual(['arc', 'polygon']);
    expect(board.dimensions).toHaveLength(1);
    expect(board.diagnostics[0]).toMatchObject({ code: 'PCB_UNSUPPORTED_SYNTAX' });
  });

  it('rejects a non-board root and trailing expressions', async () => {
    for (const text of ['(not_a_board)', '(kicad_pcb) extra']) {
      const reader = new KicadBoardReader({
        readText: () => Promise.resolve(text),
        exists: () => Promise.resolve(true),
      });
      await expect(reader.read('invalid.kicad_pcb')).rejects.toMatchObject({
        code: 'ENGINEERING_VALIDATION_FAILED',
      });
    }
  });
});
