import { describe, expect, it } from 'vitest';
import { SchematicDeveloperService } from './schematic-developer-service.js';

describe('SchematicDeveloperService', () => {
  it('describes the no-GUI agent command surface', () => {
    const capabilities = new SchematicDeveloperService().capabilities();
    expect(capabilities.noGuiRequired).toBe(true);
    expect(capabilities.commands.map(({ command }) => command)).toEqual(
      expect.arrayContaining([
        'pcb bundle install <manifest>',
        'pcb kb inspect-intelligence <symbol>',
        'pcb schematic intent validate <intent>',
        'pcb schematic preview-kicad <intent>',
        'pcb schematic write-kicad <intent> --out <dir>',
        'pcb schematic validate-generated <intent> <schematic>',
        'pcb schematic artifacts <validation-manifest>',
      ]),
    );
  });
});
