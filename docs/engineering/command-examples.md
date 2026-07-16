# Command Examples

Every command emits JSON. Commands that can fail a release set a non-zero exit code while still returning structured findings.

## Platform

```sh
pcb doctor
pcb inspect fixtures/kicad/9.0/hierarchical-schematic
pcb workspace check fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb --access read
```

## Knowledge, Bundles, and Policy

```sh
pcb knowledge ingest fixtures/knowledge/source-record.v1.json --kind datasheet --title demo --source-version v1 --license Apache-2.0 --access public
pcb knowledge list
pcb knowledge record-decision --input '{"schemaVersion":"1.0","id":"decision:demo","title":"Demo","rationale":"Reviewed."}'
pcb bundle install fixtures/bundles/ti-power-demo.v2.yaml
pcb bundle list
pcb bundle inspect bundle:ti-power-demo
pcb bundle sources bundle:ti-power-demo
pcb bundle diff bundle:ti-power-demo@1 bundle:ti-power-demo@2
pcb bundle update fixtures/bundles/ti-power-demo.v2.yaml
pcb bundle impact bundle:ti-power-demo --project fixtures/schematic-intent/valid.v1.yaml
pcb bundle lock
pcb requirements validate fixtures/requirements/reference-specification.v1.yaml
pcb policy resolve fixtures/requirements/organization-policy.v1.json fixtures/requirements/fabricator-policy.v1.yaml
```

## Architecture, Libraries, and Components

```sh
pcb architecture plan fixtures/requirements/reference-specification.v1.yaml --intent fixtures/requirements/explicit-architecture-intent.v1.yaml
pcb library validate fixtures/kicad/9.0/library-good/asset.yaml
pcb library promote --input '{"schemaVersion":"1.0","asset":"demo","decision":"approved"}'
pcb library governance
pcb component inspect fixtures/components/regulator.v1.yaml
pcb component eligibility fixtures/components/regulator.v1.yaml
pcb component select fixtures/components/regulator-selection.v1.yaml
```

## Agent Schematic Developer

```sh
pcb schematic capabilities
pcb kb ingest-symbols fixtures/kicad/9.0/library-good/regulator.kicad_sym
pcb kb ingest-footprints fixtures/kicad/9.0/library-good/regulator.kicad_mod
pcb kb catalog
pcb kb search-symbol regulator
pcb kb inspect-symbol Regulator:TPS62933
pcb kb inspect-intelligence Regulator:TPS62933
pcb schematic resolve "Regulator:TPS62933 VIN"
pcb schematic patterns list
pcb schematic patterns explain buck-regulator
pcb schematic draft --pattern pull-up --target MCU.EN --rail 3V3 --value 10k
pcb schematic draft --pattern buck-regulator --target Regulator:TPS62933 --vin 24V --vout 5V --iout 2A
pcb schematic intent validate fixtures/schematic-intent/valid.v1.yaml
pcb schematic preview-kicad fixtures/schematic-intent/valid.v1.yaml
pcb schematic write-kicad fixtures/schematic-intent/valid.v1.yaml --out artifacts/generated
pcb schematic inspect fixtures/kicad/9.0/hierarchical-schematic/controller.kicad_sch
pcb schematic netlist fixtures/kicad/9.0/hierarchical-schematic/controller.kicad_sch
pcb schematic summary fixtures/kicad/9.0/hierarchical-schematic/controller.kicad_sch
pcb schematic import-reference fixtures/kicad/9.0/hierarchical-schematic/controller.kicad_sch --source project-generated --license Apache-2.0
pcb schematic export-qa artifacts/generated/main.kicad_sch --out artifacts/visual-qa
pcb schematic compile examples/schematic/ti-half-bridge-dual-channel.v1.yaml --out artifacts/generated-ti --artifacts artifacts/ti-compile
pcb schematic validate-generated fixtures/schematic-intent/valid.v1.yaml artifacts/generated/main.kicad_sch --artifacts artifacts/review
pcb schematic artifacts artifacts/review/validation-manifest.json
```

## Verification and Board Analysis

```sh
pcb check erc fixtures/kicad/9.0/hierarchical-schematic/controller.kicad_sch --fail-on error
pcb check drc fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb --fail-on warning
pcb check engineering-erc fixtures/kicad/9.0/hierarchical-schematic/controller.kicad_sch
pcb check manufacturing-drc fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb --profile fixtures/kicad/9.0/four-layer-board/manufacturing-drc-profile.yaml
pcb board inspect fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb
pcb board mechanical fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb --requirements fixtures/kicad/9.0/four-layer-board/mechanical-requirements.yaml
pcb board stackup fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb --intent fixtures/kicad/9.0/four-layer-board/impedance-intent.yaml --profile fixtures/kicad/9.0/four-layer-board/fabricator-profile.yaml
pcb board rules fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb fixtures/kicad/9.0/four-layer-board/routing-constraints.yaml
pcb board analyze fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb --profile fixtures/kicad/9.0/four-layer-board/board-analysis-profile.yaml
pcb board placement analyze fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb --profile fixtures/kicad/9.0/four-layer-board/placement-profile.yaml
pcb board placement propose fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb --profile fixtures/kicad/9.0/four-layer-board/placement-profile.yaml
```

## Editing, Revision Diffs, and IPC

```sh
pcb revision diff before.kicad_sch after.kicad_sch --kind schematic --actor agent:codex
pcb edit ipc-discover --instance-id kicad-reference --token "$KICAD_IPC_TOKEN"
pcb edit preview fixtures/editing/guarded-edit-preview.v1.yaml
pcb edit apply fixtures/editing/guarded-edit-approved.v1.yaml
pcb transaction preview fixtures/editing/replace-board.v1.yaml
pcb transaction apply fixtures/editing/replace-board.v1.yaml
pcb transaction recover tx:replace-board
pcb ipc discover --instance-id kicad-reference
pcb ipc execute kicad-reference --operation get-open-documents
```

## Manufacturing, Quality, Operations, and Security

```sh
pcb manufacturing export fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb --policy fixtures/kicad/9.0/four-layer-board/manufacturing-export-policy.yaml --output artifacts/manufacturing
pcb manufacturing plan-jobset examples/reference-design/manufacturing-jobset.v1.yaml
pcb manufacturing run-jobset examples/reference-design/manufacturing-jobset.v1.yaml
pcb manufacturing bundle-release examples/reference-design/manufacturing-jobset.v1.yaml --output artifacts/reference/release
pcb mechanical review fixtures/kicad/9.0/four-layer-board/controller.kicad_pcb --profile fixtures/kicad/9.0/four-layer-board/mechanical-review-profile.yaml --output artifacts/mechanical
pcb mcp surface
pcb mcp session inspect fixtures/mcp/session/session.yaml
pcb quality fixture-matrix fixtures/quality/kicad-compatibility-matrix.v1.yaml
pcb quality reference-design examples/reference-design/reference-workflow.v1.yaml
pcb quality performance-budgets fixtures/quality/performance-budgets.v1.yaml
pcb ops diagnostics --correlation-id local-check --env HOME,PATH,NPM_TOKEN
pcb ops release-plan fixtures/distribution/release-plan.v1.yaml
pcb security harden fixtures/security/threat-model.v1.yaml
```
