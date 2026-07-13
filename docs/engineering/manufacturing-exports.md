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

## Jobsets and release bundles

Manufacturing jobsets let an agent execute multiple KiCad export packages from one versioned, deterministic plan. Unknown job kinds are rejected by schema validation; the supported job kind is `manufacturing-export`. Jobs are sorted by ID before planning and execution so repeated runs have stable ordering. Disabled jobs are reported as skipped. Failed jobs are retained in the result and do not hide later job outcomes.

```yaml
schemaVersion: '1.0'
name: controller-factory-release
sourceRevision: abc123
jobs:
  - id: main-board
    kind: manufacturing-export
    boardPath: boards/controller.kicad_pcb
    schematicPath: schematics/controller.kicad_sch
    policyPath: policies/factory.yaml
    outputDirectory: artifacts/factory/main-board
release:
  outputDirectory: releases/controller-factory
  signing:
    mode: hash-only
    signer: pcb-cli
```

CLI workflow:

```sh
pcb manufacturing plan-jobset manufacturing-jobset.yaml
pcb manufacturing run-jobset manufacturing-jobset.yaml
pcb manufacturing bundle-release manufacturing-jobset.yaml
```

The MCP equivalents are `plan_manufacturing_jobset`, `run_manufacturing_jobset`, and `bundle_manufacturing_release`.

Release bundling runs the jobset, refuses to publish when any job failed, reloads each export `manifest.json`, verifies the manifest hash, verifies the recorded job result matches the exported manifest, and checks every artifact path exists. Only after those gates pass does it write `release-manifest.json`, `checksums.sha256`, and `signature.txt` into the release directory. The default signer is hash-only and deterministic; the service accepts a signer port so external detached signing can be introduced without changing the CLI contract.
