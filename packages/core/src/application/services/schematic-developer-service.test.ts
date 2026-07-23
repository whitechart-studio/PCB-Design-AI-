import { describe, expect, it } from 'vitest';
import { SchematicDeveloperService } from './schematic-developer-service.js';

describe('SchematicDeveloperService', () => {
  it('describes the no-GUI agent command surface', () => {
    const capabilities = new SchematicDeveloperService().capabilities();
    expect(capabilities.noGuiRequired).toBe(true);
    expect(capabilities.commands.map(({ command }) => command)).toEqual(
      expect.arrayContaining([
        'pcb bundle install <manifest>',
        'pcb bundle inspect-pattern <bundle> <pattern>',
        'pcb schematic plan --bundle <bundle> --pattern <pattern>',
        'pcb kb inspect-intelligence <symbol>',
        'pcb schematic intent validate <intent>',
        'pcb schematic qa analyze <intent> --bundle <bundle> --pattern <pattern>',
        'pcb schematic qa propose <intent> --bundle <bundle> --pattern <pattern>',
        'pcb schematic qa repair preview <intent> --output <repaired.json> --proposals <ids>',
        'pcb schematic qa repair apply <intent> --output <repaired.json> --proposals <ids> --approve <planHash> --approved-by <actor>',
        'pcb schematic preview-kicad <intent>',
        'pcb schematic write-kicad <intent> --out <dir>',
        'pcb schematic validate-generated <intent> <schematic>',
        'pcb schematic hierarchy <schematic>',
        'pcb schematic pcb-readiness <intent> <schematic> --artifacts <dir>',
        'pcb schematic artifacts <validation-manifest>',
      ]),
    );
  });

  it('plans a no-GUI schematic generation workflow from bundle pattern metadata', () => {
    const plan = new SchematicDeveloperService().plan({
      bundlePattern: {
        schemaVersion: '1.0',
        bundle: { id: 'bundle:ti-power-demo', version: '2026.07.01' },
        pattern: {
          id: 'pattern:buck-regulator',
          name: 'Buck regulator',
          category: 'power-regulator',
          sourceIds: ['source:ti-datasheet'],
          trustState: 'reviewed',
          requiredSymbols: [
            {
              role: 'controller',
              symbolIds: ['component:tps-demo'],
              requiredPinRoles: ['vin', 'ground', 'switch', 'feedback'],
              sourceIds: ['source:ti-datasheet'],
            },
          ],
          requiredNets: [
            { role: 'input-rail', name: 'VIN', required: true, sourceIds: ['source:ti-datasheet'] },
          ],
          generatedComponents: [
            {
              role: 'input-capacitor',
              kind: 'capacitor',
              count: 2,
              sourceIds: ['source:ti-datasheet'],
            },
          ],
          placementHints: [],
          validationRules: [
            {
              id: 'pattern-rule:buck-feedback-divider',
              kind: 'connectivity',
              severity: 'error',
              message: 'Feedback divider midpoint must connect to FB.',
              sourceIds: ['source:ti-datasheet'],
            },
          ],
          drawingHints: {
            sheetName: 'Power',
            title: 'Buck Regulator',
            blockOrder: ['input', 'controller', 'output'],
            alignRepeatedChannels: false,
          },
        },
        citationCoverage: { citedSourceIds: ['source:ti-datasheet'], missingSourceIds: [] },
        findings: [],
      },
      intentPath: 'intent.yaml',
      outputDirectory: 'artifacts/schematic',
      schematicPath: 'artifacts/schematic/main.kicad_sch',
      artifactsDirectory: 'artifacts/review',
    });
    expect(plan.ready).toBe(true);
    expect(plan.requiredSymbols).toEqual([
      {
        role: 'controller',
        category: undefined,
        symbolIds: ['component:tps-demo'],
        requiredPinRoles: ['vin', 'ground', 'switch', 'feedback'],
      },
    ]);
    expect(plan.steps.map(({ id }) => id)).toEqual([
      'inspect-pattern',
      'inspect-symbol-intelligence',
      'learn-reference-schematic',
      'draft-intent',
      'validate-intent',
      'qa-analyze',
      'qa-propose',
      'qa-repair-preview',
      'qa-repair-apply',
      'preview-kicad',
      'write-kicad',
      'report-hierarchy',
      'validate-generated',
      'pcb-readiness',
    ]);
    expect(plan.steps.at(-1)?.command).toContain('pcb schematic pcb-readiness');
  });

  it('marks plans with blocking bundle findings as not ready', () => {
    const plan = new SchematicDeveloperService().plan({
      bundlePattern: {
        schemaVersion: '1.0',
        bundle: { id: 'bundle:ti-power-demo', version: '2026.07.01' },
        pattern: {
          id: 'pattern:half-bridge',
          name: 'Half bridge',
          category: 'power-stage',
          sourceIds: [],
          trustState: 'revoked',
          requiredSymbols: [],
          requiredNets: [],
          generatedComponents: [],
          placementHints: [],
          validationRules: [],
        },
        citationCoverage: { citedSourceIds: [], missingSourceIds: [] },
        findings: [
          {
            code: 'BUNDLE_PATTERN_STALE_OR_REVOKED',
            severity: 'error',
            message: 'Pattern pattern:half-bridge is revoked.',
            remediation: 'Use a reviewed bundle version.',
          },
        ],
      },
    });
    expect(plan.ready).toBe(false);
    expect(plan.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'BUNDLE_PATTERN_STALE_OR_REVOKED' }),
      ]),
    );
  });
});
