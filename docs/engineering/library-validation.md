# KiCad library validation

Library validation treats a symbol, footprint, and 3D model as one governed asset chain. A versioned YAML or JSON manifest records approved datasheet identity, pin expectations, body dimensions, alignment tolerance, transform intent, and approved waivers.

The validator checks symbol datasheet agreement, pin numbers, names, electrical types, and duplicates; footprint pad numbering, drill-to-pad geometry, courtyard presence, and symbol-to-pad mapping; and 3D model presence, STEP/WRL format, controlled body dimensions, and footprint alignment tolerance.

Every finding has a stable code, severity, asset category, object-level location, remediation, and waiver state. Error findings fail unless an exact code/object waiver supplies a substantive reason, approver, and timestamp. A waiver never removes the original finding.

Controlled STEP fixtures include a `PCB_BODY_MM width height depth` metadata comment. This produces a deterministic footprint/model alignment projection without trusting arbitrary CAD parsers. Reports expose dimensions, deltas, and tolerance status for automated review rendering and later 3D pipelines.

```bash
pcb library validate fixtures/kicad/9.0/library-good/asset.yaml
pcb library validate fixtures/kicad/defective/library-bad/asset.yaml
```

The defective command exits with engineering-validation code 5. MCP exposes the equivalent read-only `validate_library_asset` tool. All manifest and asset paths pass through the canonical workspace boundary; neither interface modifies files or grants production approval.
