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
          command: 'pcb kb inspect-intelligence <symbol>',
          mutates: false,
          output: 'pin roles, support-circuit requirements, layout cautions, and source IDs',
          safety: 'reads governed component intelligence without modifying design files',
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
          command: 'pcb schematic artifacts <validation-manifest>',
          mutates: false,
          output: 'generated schematic validation manifest',
          safety: 'reads manifest and review artifact references without modifying design files',
        },
      ],
      recommendedFlow: [
        'install or lock knowledge bundles',
        'inspect component intelligence for pin roles and support-circuit requirements',
        'draft SchematicIntent from pattern or agent input',
        'validate SchematicIntent',
        'preview KiCad generation without writing files',
        'write KiCad schematic files',
        'validate generated schematic and review artifacts',
      ],
    };
  }
}
