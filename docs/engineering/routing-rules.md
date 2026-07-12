# Governed routing rules

The routing-rule service converts versioned engineering policy into deterministic, reviewable KiCad design rules. It reads normalized board nets and copper layers, resolves policy by explicit integer priority, and never modifies the source board.

## Constraint model

Every document declares fabrication limits, optional per-net electrical metadata, and one or more rules. Selectors may use exact net names, regular expressions, or signal types. Supported constraints include width ranges, clearance, current, impedance, differential pair gap and skew, length, via limits, topology, return path, and permitted or forbidden copper layers. All dimensions use explicit millimetre fields; current, voltage, impedance, and tolerance fields include their units in their names.

Equal-priority disagreement is an error. Higher-priority values override lower-priority values and both decisions remain visible in the per-net audit trail. Cross-field and board-aware validation catches missing nets or layers, fabrication-limit violations, current overruns, inconsistent impedance, non-reciprocal differential pairs, invalid return nets, and impossible effective ranges.

## Interfaces

```sh
npm run pcb -- board rules fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb fixtures/kicad/9.0/four-layer-board/routing-constraints.yaml
```

The read-only MCP equivalent is `synthesize_board_rules` with `boardPath` and `constraintsPath`. Both return the same versioned result: effective constraints, precedence evidence, deterministic net classes, KiCad `.kicad_dru` text, and actionable findings. Invalid engineering output is returned for inspection with `valid: false`; the CLI exits with engineering-validation status 5.

Generated rule text is stable for identical board and policy inputs and passes a syntax round-trip guard before it is returned. Consumers should persist it through the governed artifact workflow rather than writing directly beside source designs.
