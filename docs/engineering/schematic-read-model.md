# Schematic read model and connectivity

The schematic pipeline provides a read-only, versioned view of KiCad hierarchy, symbols, pins, wires, labels, junctions, and normalized electrical connectivity. KiCad remains the source of authority; every result includes the input path, a SHA-256 content fingerprint, and native UUIDs where available.

For generated schematics, the write-side pre-generation contract is documented separately in
[schematic intent](schematic-intent.md). `SchematicIntent` describes what should be generated and
why; this read model describes what KiCad files actually contain.

## Commands

```bash
pcb schematic inspect design.kicad_sch
pcb schematic netlist design.kicad_sch
pcb schematic summary design.kicad_sch
pcb schematic hierarchy design.kicad_sch
```

`inspect` parses the structural model. `netlist` joins wire segments at pins, labels, endpoints, and junctions; identical label names form one logical net. `summary` returns deterministic counts, components, power rails, named interfaces, and unconnected pins. Components are reference-sorted and nets have stable content-derived identifiers.
`hierarchy` returns a root-first sheet tree, deterministic page order, per-sheet component and label
counts, cross-sheet label groups, unresolved hierarchical labels, and findings for orphan sheets,
cycles, duplicate sheet IDs, and duplicate sheet files.

The MCP server exposes the same application services through `inspect_schematic`,
`get_schematic_netlist`, `summarize_schematic`, and `report_schematic_hierarchy`. These operations
are workspace-confined and read-only.

## Pin resolution and diagnostics

KiCad instance pins normally reference definitions embedded in `lib_symbols`. The adapter resolves local library-pin coordinates through symbol placement and rotation. Explicit instance coordinates are also supported. Missing definitions remain visible as `SCH_PIN_POSITION_UNAVAILABLE` diagnostics and are excluded from connectivity rather than silently attached to a guessed net.

Malformed S-expressions fail with an engineering-validation error containing the source line. Wires with fewer than two valid points produce `SCH_WIRE_INVALID`. Unknown syntax is retained safely outside the normalized model and never changes connectivity implicitly.

The fixture set separates a KiCad-loaded conformance file from a compact semantic parser model. This keeps the design-authority check explicit while allowing focused topology cases to remain reviewable.

## Determinism and units

Coordinates are millimetres under [ADR-0003](../adr/0003-units-and-coordinates.md). Object identity follows [ADR-0005](../adr/0005-stable-object-identity.md). Results are independent of JSON formatting and carry the source fingerprint required to detect stale queries.
