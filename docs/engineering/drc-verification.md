# DRC and manufacturing verification

The verification boundary combines native KiCad DRC reports with deterministic, profile-driven manufacturing analysis. Both surfaces are read-only and preserve the board as the source of truth.

## Native KiCad reports

The KiCad adapter invokes `kicad-cli pcb drc` with an argument array, writes its JSON report to an isolated temporary path, parses it, and removes the temporary file in a `finally` block. Supported v1 reports normalize violations, unconnected items, exclusions, severities, rule identity, affected objects, millimetre coordinates, layers, categories, and source provenance. A SHA-256 report fingerprint makes retained evidence independently identifiable. Release policy can fail on errors, warnings, or never; excluded findings remain visible but do not gate release.

## Manufacturing profiles

Manufacturing DRC profiles declare explicit millimetre and percentage limits for track width, drills, annular rings, edge clearance, mask, paste, silkscreen, courtyard, test access, and copper balance. The normalized board model directly proves track, drill, annular-ring, edge, test-point, and routed-copper checks. Edge clearance uses the outer axis-aligned extent derived from `Edge.Cuts`, and the report records that assumption. Mask, paste, footprint silkscreen, and courtyard primitives are not yet normalized, so the report emits evidence-gap warnings and requires the native KiCad report as complementary release evidence.

Findings are separated into fabrication, assembly, electrical, and mechanical categories. Every waiver has an identifier, exact code and scope, justification, approver, and optional expiry date. Active waivers remain attached to findings and are counted separately; expired waivers never suppress release policy.

```sh
npm run pcb -- check drc board.kicad_pcb --fail-on warning
npm run pcb -- check manufacturing-drc board.kicad_pcb --profile manufacturing-drc-profile.yaml
```

The read-only MCP equivalent for profile analysis is `run_manufacturing_drc`.
