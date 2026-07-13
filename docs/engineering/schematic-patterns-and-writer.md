# Schematic patterns and writer

Schematic patterns expand common support-circuit intent into `SchematicIntent`. The KiCad writer
then turns valid intent into deterministic `.kicad_sch` files for review and downstream validation.

## Pattern discovery

```bash
pcb schematic patterns list
pcb schematic patterns explain pull-up
```

## Draft a pull-up

First ingest the project symbol knowledge needed by the resolver and pattern expander:

```bash
pcb kb ingest-symbols path/to/project-symbols.kicad_sym
```

Then draft a pull-up intent:

```bash
pcb schematic draft --pattern pull-up --target MCU:ESP32.EN --rail 3V3 --value 10k
```

Pattern drafting returns `SchematicIntent` plus the same validation report used by
`pcb schematic intent validate`.

## Write KiCad

```bash
pcb schematic intent validate fixtures/schematic-intent/valid.v1.yaml
pcb schematic write-kicad fixtures/schematic-intent/valid.v1.yaml --out artifacts/generated
pcb schematic inspect artifacts/generated/main.kicad_sch
```

The writer is intentionally conservative. It emits simple symbol placements, global labels, and
wire-to-label segments that are easy to parse and diff. Layout aesthetics can improve later, but
connectivity must remain the authority.
