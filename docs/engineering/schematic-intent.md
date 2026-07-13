# Schematic intent

`SchematicIntent` is the write-side model for generated schematics. It sits between the
architecture/component knowledge layers and KiCad `.kicad_sch` output.

The existing schematic read model answers, "What is already in this KiCad schematic?" The intent
model answers, "What should the generator create, and why is that electrically allowed?"

## Purpose

Intent is deliberately more semantic than KiCad drawing geometry:

- hierarchical sheets describe functional structure,
- component instances reference approved symbol and footprint assets,
- pins declare required nets or explicit no-connect handling,
- nets carry domain and requirement traceability,
- connections bind component pins to nets,
- support circuits capture generated patterns such as pull-ups and decoupling,
- layout hints are advisory and never the authority for connectivity,
- approval gates block generation when upstream engineering decisions are unresolved.

KiCad remains the output and validation authority. Intent must validate before a future writer emits
schematic files, and generated schematics must still pass parser, netlist, ERC, and artifact review
gates.

## CLI

```bash
pcb schematic intent validate fixtures/schematic-intent/valid.v1.yaml
```

The command returns a deterministic validation report. Blocking findings set exit code 5, matching
the rest of the engineering-validation CLI surface.

## Relationship to the read model

- `SchematicIntent` is pre-generation and requirement/component driven.
- `SchematicReadModel` is post-generation or existing-design inspection.
- Future validation should compare the normalized netlist from the read model against the endpoint
  bindings in the intent model.

Reusable support-circuit expansion and KiCad writing are documented in
[schematic patterns and writer](schematic-patterns-and-writer.md).
