# Deterministic manufacturing exports

The manufacturing export boundary produces Gerber X2, Excellon drill, fabrication PDF, assembly SVG, STEP, normalized BOM, pick-and-place, stack-up notes, impedance notes, test-point reports, and optional schematic PDF. A versioned policy controls required artifacts, layer lists, metric/decimal drill settings, procurement release gates, variants, DNP state, and the documented placement rotation convention.

Every package is generated in an authorized sibling staging directory. KiCad commands use argument arrays without a shell. Files must be non-empty and pass type-specific structural validation before publication: Gerber format/unit/end markers, Excellon header/end markers, PDF and STEP signatures, SVG structure, CSV records, and JSON parsing. Expected Gerber layers are verified explicitly. KiCad creation timestamps are canonicalized to the Unix epoch with length-preserving, format-aware substitutions before validation and hashing; this changes metadata only, not manufacturing geometry, and the manifest records the normalization. The previous package remains intact on failure; a successful package is renamed into place and includes stable names, SHA-256 hashes, source revision, KiCad version, exact settings, findings, and a deterministic manifest hash.

Placement coordinates are footprint centroids in millimetres. Rotation is counter-clockwise as viewed from the top; bottom-side KiCad rotation is normalized with `360 - rotation`. BOM grouping keys include value, footprint, manufacturer, manufacturer part number, DNP state, and sorted variants. Missing manufacturer identity gates release when policy requires it.

```sh
pcb manufacturing export board.kicad_pcb \
  --policy manufacturing-export-policy.yaml \
  --output artifacts/manufacturing-release \
  --schematic controller.kicad_sch
```

The MCP equivalent is `export_manufacturing_package`. It can write only within configured artifact roots and returns the same manifest.
