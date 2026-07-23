import type { BundlePatternInspectionReport } from '@pcb/contracts';

export type SchematicGenerationPlanInput = {
  bundlePattern?: BundlePatternInspectionReport;
  bundleRef?: string;
  patternId?: string;
  intentPath?: string;
  outputDirectory?: string;
  schematicPath?: string;
  artifactsDirectory?: string;
};

export class SchematicDeveloperService {
  capabilities() {
    return {
      schemaVersion: '1.0' as const,
      mode: 'cli-first-schematic-developer' as const,
      noGuiRequired: true,
      commands: [
        {
          command: 'pcb bundle install <manifest>',
          mutates: true,
          output: 'installed knowledge bundle',
          safety: 'writes only to configured bundle registry roots',
        },
        {
          command: 'pcb bundle lock',
          mutates: true,
          output: 'reproducible bundle lockfile',
          safety: 'pins installed bundle versions and hashes',
        },
        {
          command: 'pcb bundle inspect-pattern <bundle> <pattern>',
          mutates: false,
          output: 'citation-backed schematic pattern requirements',
          safety: 'reads installed manufacturer bundle metadata before schematic drafting',
        },
        {
          command: 'pcb schematic plan --bundle <bundle> --pattern <pattern>',
          mutates: false,
          output: 'agent execution plan for no-GUI schematic generation',
          safety: 'preflights bundle evidence and required generation gates without file writes',
        },
        {
          command: 'pcb kb inspect-intelligence <symbol>',
          mutates: false,
          output: 'pin roles, support-circuit requirements, layout cautions, and source IDs',
          safety: 'reads governed component intelligence without modifying design files',
        },
        {
          command: 'pcb kb learn-reference-schematic <schematic>',
          mutates: true,
          output: 'learned reference schematic pattern summary',
          safety:
            'reads a workspace-confined KiCad schematic and writes deterministic pattern evidence to the schematic KB',
        },
        {
          command: 'pcb kb search-reference-patterns <query>',
          mutates: false,
          output: 'learned reference schematic patterns',
          safety: 'reads persisted pattern evidence without modifying design files',
        },
        {
          command: 'pcb schematic draft --pattern <pattern>',
          mutates: false,
          output: 'SchematicIntent JSON',
          safety: 'returns intent before KiCad file writes',
        },
        {
          command:
            'pcb schematic draft --pattern buck-regulator --target <symbol> --vin <V> --vout <V> --iout <A>',
          mutates: false,
          output: 'equation-backed buck-regulator SchematicIntent JSON',
          safety: 'requires trusted component intelligence and explicit units before generation',
        },
        {
          command: 'pcb schematic intent validate <intent>',
          mutates: false,
          output: 'intent validation report',
          safety: 'blocks invalid intent before generation',
        },
        {
          command: 'pcb schematic qa analyze <intent> --bundle <bundle> --pattern <pattern>',
          mutates: false,
          output: 'pin-role connectivity QA report',
          safety: 'reads intent and installed bundle metadata without mutating schematic files',
        },
        {
          command: 'pcb schematic qa propose <intent> --bundle <bundle> --pattern <pattern>',
          mutates: false,
          output: 'approval-required connection repair proposals',
          safety: 'proposes explicit operations for review but does not apply them',
        },
        {
          command:
            'pcb schematic qa repair preview <intent> --output <repaired.json> --proposals <ids>',
          mutates: false,
          output: 'deterministic repair plan and planHash',
          safety: 'validates selected repairs and the post-repair QA result without writing files',
        },
        {
          command:
            'pcb schematic qa repair apply <intent> --output <repaired.json> --proposals <ids> --approve <planHash> --approved-by <actor>',
          mutates: true,
          output: 'new repaired SchematicIntent JSON artifact',
          safety:
            'requires exact plan-hash approval, preserves the source intent, and writes only to approved roots',
        },
        {
          command: 'pcb schematic preview-kicad <intent>',
          mutates: false,
          output: 'deterministic KiCad write preview',
          safety: 'checks hierarchy and structural write constraints without creating files',
        },
        {
          command: 'pcb schematic write-kicad <intent> --out <dir>',
          mutates: true,
          output: 'KiCad schematic files',
          safety: 'writes only to approved output roots',
        },
        {
          command: 'pcb schematic validate-generated <intent> <schematic>',
          mutates: false,
          output: 'generated schematic validation report',
          safety: 'runs intent, netlist, ERC, and review artifact checks before PCB generation',
        },
        {
          command: 'pcb schematic hierarchy <schematic>',
          mutates: false,
          output: 'hierarchical sheet tree, page order, and cross-sheet label report',
          safety: 'reads KiCad hierarchy without modifying design files',
        },
        {
          command: 'pcb schematic pcb-readiness <intent> <schematic> --artifacts <dir>',
          mutates: true,
          output: 'PCB handoff readiness report and deterministic BOM artifact',
          safety:
            'blocks missing or placeholder footprints before PCB generation and writes only review artifacts',
        },
        {
          command: 'pcb schematic artifacts <validation-manifest>',
          mutates: false,
          output: 'generated schematic validation manifest',
          safety: 'reads manifest and review artifact references without modifying design files',
        },
      ],
      recommendedFlow: [
        'install or lock knowledge bundles',
        'inspect component intelligence for pin roles and support-circuit requirements',
        'learn from reference schematics when a comparable professional design exists',
        'draft SchematicIntent from pattern or agent input',
        'validate SchematicIntent',
        'run schematic QA and review proposed pin-connection fixes',
        'preview KiCad generation without writing files',
        'write KiCad schematic files',
        'inspect hierarchy and page order',
        'validate generated schematic and review artifacts',
        'check PCB readiness before layout handoff',
      ],
    };
  }

  plan(input: SchematicGenerationPlanInput = {}) {
    const pattern = input.bundlePattern?.pattern;
    const bundle = input.bundlePattern?.bundle;
    const bundleRef = input.bundleRef ?? (bundle ? `${bundle.id}@${bundle.version}` : '<bundle>');
    const patternId = input.patternId ?? pattern?.id ?? '<pattern>';
    const intentPath = input.intentPath ?? '<intent>';
    const outputDirectory = input.outputDirectory ?? '<out-dir>';
    const schematicPath = input.schematicPath ?? '<schematic>';
    const artifactsDirectory = input.artifactsDirectory ?? '<artifacts-dir>';
    const inheritedFindings = input.bundlePattern?.findings ?? [];
    const findings = [
      ...(input.bundlePattern
        ? []
        : [
            {
              code: 'SCHEMATIC_PLAN_PATTERN_NOT_INSPECTED',
              severity: 'warning' as const,
              message: 'Schematic plan was produced without installed bundle pattern inspection.',
              remediation:
                'Run pcb schematic plan with --bundle and --pattern so source citations and pattern requirements are included.',
            },
          ]),
      ...inheritedFindings.map((finding) => ({
        code: finding.code,
        severity: finding.severity,
        message: finding.message,
        remediation: finding.remediation,
      })),
    ].sort((left, right) => left.code.localeCompare(right.code));
    const ready = !findings.some((finding) => finding.severity === 'error');
    return {
      schemaVersion: '1.0' as const,
      mode: 'cli-first-schematic-developer' as const,
      ready,
      bundle: bundle ?? { id: input.bundleRef ?? '<bundle>', version: '<unknown>' },
      patternId,
      requiredSymbols:
        pattern?.requiredSymbols.map((symbol) => ({
          role: symbol.role,
          category: symbol.category,
          symbolIds: symbol.symbolIds,
          requiredPinRoles: symbol.requiredPinRoles,
        })) ?? [],
      requiredNets:
        pattern?.requiredNets.map((net) => ({
          role: net.role,
          name: net.name,
          required: net.required,
        })) ?? [],
      generatedComponents:
        pattern?.generatedComponents.map((component) => ({
          role: component.role,
          kind: component.kind,
          value: component.value,
          count: component.count,
        })) ?? [],
      validations:
        pattern?.validationRules.map((rule) => ({
          id: rule.id,
          kind: rule.kind,
          severity: rule.severity,
          message: rule.message,
        })) ?? [],
      drawingHints: pattern?.drawingHints,
      steps: [
        {
          id: 'inspect-pattern',
          command: `pcb bundle inspect-pattern ${bundleRef} ${patternId}`,
          mcpTool: 'inspect_bundle_pattern',
          purpose: 'Load manufacturer pattern requirements, source citations, and drawing hints.',
        },
        {
          id: 'inspect-symbol-intelligence',
          command: 'pcb kb inspect-intelligence <symbol>',
          mcpTool: 'inspect_component_intelligence',
          purpose: 'Verify required pin roles, support circuits, and layout cautions.',
        },
        {
          id: 'learn-reference-schematic',
          command: 'pcb kb learn-reference-schematic <schematic>',
          mcpTool: 'learn_reference_schematic_pattern',
          purpose:
            'Capture reusable component, net-domain, and hierarchy evidence from a known-good KiCad schematic.',
        },
        {
          id: 'draft-intent',
          command: `pcb schematic draft --pattern ${patternId} --target <target>`,
          mcpTool: 'draft_schematic_intent',
          purpose: 'Create SchematicIntent from the selected pattern and agent inputs.',
        },
        {
          id: 'validate-intent',
          command: `pcb schematic intent validate ${intentPath}`,
          mcpTool: 'validate_schematic_intent',
          purpose:
            'Block invalid endpoints, missing nets, unallocated requirements, and policy gates.',
        },
        {
          id: 'qa-analyze',
          command: `pcb schematic qa analyze ${intentPath} --bundle ${bundleRef} --pattern ${patternId}`,
          mcpTool: 'analyze_schematic_qa',
          purpose:
            'Analyze pin-role connectivity, bundle rules, and support-circuit risks before previewing KiCad output.',
        },
        {
          id: 'qa-propose',
          command: `pcb schematic qa propose ${intentPath} --bundle ${bundleRef} --pattern ${patternId}`,
          mcpTool: 'propose_schematic_qa_fixes',
          purpose:
            'Return approval-required connection or support-circuit repair proposals when QA finds correctable issues.',
        },
        {
          id: 'qa-repair-preview',
          command: `pcb schematic qa repair preview ${intentPath} --output ${outputDirectory}/qa-repaired-intent.json --proposals <ids> --bundle ${bundleRef} --pattern ${patternId}`,
          mcpTool: 'preview_schematic_qa_repairs',
          purpose:
            'Validate selected proposal operations, compare pre/post QA, and return an exact approval hash.',
        },
        {
          id: 'qa-repair-apply',
          command: `pcb schematic qa repair apply ${intentPath} --output ${outputDirectory}/qa-repaired-intent.json --proposals <ids> --bundle ${bundleRef} --pattern ${patternId} --approve <planHash> --approved-by <actor>`,
          mcpTool: 'apply_schematic_qa_repairs',
          purpose:
            'Write a new repaired intent only after approval of the exact validated repair plan.',
        },
        {
          id: 'preview-kicad',
          command: `pcb schematic preview-kicad ${intentPath}`,
          mcpTool: 'preview_kicad_schematic',
          purpose: 'Review deterministic sheet/component/net write plan before file creation.',
        },
        {
          id: 'write-kicad',
          command: `pcb schematic write-kicad ${intentPath} --out ${outputDirectory}`,
          mcpTool: 'write_kicad_schematic_preview',
          purpose: 'Write KiCad-native schematic files inside an approved workspace root.',
        },
        {
          id: 'report-hierarchy',
          command: `pcb schematic hierarchy ${schematicPath}`,
          mcpTool: 'report_schematic_hierarchy',
          purpose: 'Confirm sheet tree, page order, and unresolved cross-sheet labels.',
        },
        {
          id: 'validate-generated',
          command: `pcb schematic validate-generated ${intentPath} ${schematicPath} --artifacts ${artifactsDirectory}`,
          mcpTool: 'validate_generated_schematic',
          purpose: 'Gate generated schematic against intent, ERC, netlist, and review artifacts.',
        },
        {
          id: 'pcb-readiness',
          command: `pcb schematic pcb-readiness ${intentPath} ${schematicPath} --artifacts ${artifactsDirectory}`,
          mcpTool: 'inspect_schematic_pcb_readiness',
          purpose:
            'Confirm BOM, footprint coverage, and generated netlist summary before PCB layout handoff.',
        },
      ],
      findings,
    };
  }
}
