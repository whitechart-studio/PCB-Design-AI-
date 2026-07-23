# Agent-first schematic CLI

The schematic developer is a headless CLI workflow for AI agents, CI, and engineers. It avoids GUI
automation for schematic creation. KiCad remains the file format, validation, export, and optional
human editing environment.

## Command Surface

```bash
pcb schematic capabilities
pcb bundle install fixtures/bundles/ti-power-demo.v1.yaml
pcb bundle list
pcb bundle inspect bundle:ti-power-demo
pcb bundle inspect-pattern bundle:ti-power-demo pattern:half-bridge-gate-driver
pcb bundle lock
pcb schematic plan --bundle bundle:ti-power-demo --pattern pattern:half-bridge-gate-driver
pcb kb inspect-symbol Regulator:TPS62933
pcb kb inspect-intelligence Regulator:TPS62933
pcb kb learn-reference-schematic references/ti-half-bridge.kicad_sch
pcb kb search-reference-patterns LMG1210
pcb kb inspect-reference-pattern <pattern-id>
pcb schematic draft --pattern pull-up --target MCU.EN --rail 3V3 --value 10k
pcb schematic draft --pattern buck-regulator --target Regulator:TPS62933 --vin 24V --vout 5V --iout 2A
pcb schematic intent validate intent.yaml
pcb schematic resolve-symbols intent.yaml
pcb schematic qa analyze intent.yaml --bundle <bundle> --pattern <pattern>
pcb schematic qa propose intent.yaml --bundle <bundle> --pattern <pattern>
pcb schematic qa repair preview intent.yaml --output artifacts/qa/repaired.json --proposals <ids>
pcb schematic qa repair apply intent.yaml --output artifacts/qa/repaired.json --proposals <ids> --approve <planHash> --approved-by <actor>
pcb schematic preview-kicad intent.yaml --production
pcb schematic write-kicad intent.yaml --out artifacts/design --production
pcb schematic hierarchy artifacts/design/main.kicad_sch
pcb schematic validate-generated intent.yaml artifacts/design/main.kicad_sch --artifacts artifacts/review
pcb schematic pcb-readiness intent.yaml artifacts/design/main.kicad_sch --artifacts artifacts/review
pcb schematic artifacts artifacts/review/validation-manifest.json
```

All commands return JSON. Mutating commands write only through the workspace boundary and approved
write roots. `preview-kicad` and `validate-generated` both return `productionQuality`, a scored
gate with a default threshold of 70 for each category. `validate-generated` runs the generated
schematic through intent validation, normalized netlist comparison, KiCad ERC, visual QA, KiCad
PDF/SVG render export, review artifact creation, PCB-readiness checks, and an approval manifest.
`pcb-readiness` prints the BOM, footprint coverage, and netlist summary portion of the same gate so
agents can block PCB layout when production parts are missing footprints or still use placeholder
package assignments.

## Agent Flow

1. Install or inspect locked knowledge bundles.
2. Inspect the bundle pattern that will drive the schematic grammar.
3. Learn from comparable reference schematics when the design has a known-good precedent.
4. Run `pcb schematic plan` to produce the agent execution plan and readiness findings.
5. Resolve component and pin references through the knowledge base.
6. Draft `SchematicIntent` from explicit intent, a pattern, or a future bundle-backed generator.
7. Validate intent before writing schematic files.
8. Resolve every intent component symbol against the ingested KiCad symbol catalog.
9. Analyze bundle-backed pin connectivity and generate repair proposals.
10. Preview explicitly selected repairs and apply only an exactly approved plan to a new intent artifact.
11. Preview KiCad generation to inspect hierarchy, counts, symbol findings, and structural findings without writes.
12. Write deterministic KiCad schematic files.
13. Inspect generated hierarchy and page order.
14. Validate generated schematics and review exported artifacts.
15. Run `pcb schematic pcb-readiness` before any PCB layout generation.

The CLI is the deterministic execution layer. MCP tools should call the same services rather than
duplicating schematic logic.

## Completion Checklist

- The design starts from a requirements or explicit schematic-intent input.
- Vendor/library knowledge comes from an installed bundle or ingested library catalog.
- Component pin roles, support-circuit requirements, assumptions, and layout cautions are inspectable.
- Ingested symbols expose pin geometry and symbol bounds; missing geometry is treated as a
  pre-write readiness warning.
- `pcb schematic intent validate` passes before any write.
- `pcb schematic resolve-symbols` resolves each component to one catalog symbol; missing or
  ambiguous symbols block generation when the catalog is populated.
- `pcb schematic qa analyze` and `propose` remain read-only. Repair preview reruns QA against an
  in-memory repaired copy, and repair apply requires the exact `planHash`, an approver identity,
  explicit proposal IDs, and a new JSON output path.
- `pcb kb learn-reference-schematic` can persist component-family, net-domain, hierarchy, and
  source-hash evidence from a known-good KiCad schematic. This supports agent reasoning and future
  bundle authoring; it does not automatically clone the reference design into a new schematic.
- `pcb schematic preview-kicad` is reviewed before generated KiCad files are written, including
  symbol-resolution findings, placement regions, orthogonal wiring style, hierarchical sheet
  ports, labels, power/ground symbols, no-connect markers, and the `productionQuality` score for
  intent semantics, title block, symbol geometry, placement, routing, hierarchy, and PCB handoff.
  In `--production` mode, every emitted symbol and pin must come from catalog-backed KiCad geometry;
  generated fallback geometry is a blocking finding.
- `pcb schematic write-kicad` consumes the reviewed preview plan so generated symbols, labels,
  hierarchical sheet pins, power/ground domains, and no-connect markers match the agent-facing
  contract. Production writes should use `--production` after symbol libraries are ingested.
- `pcb schematic hierarchy` reports the root-first sheet tree, page order, cross-sheet labels, and
  unresolved hierarchical labels before export.
- `pcb schematic validate-generated` creates a validation manifest, review SVG, BOM JSON, visual QA
  JSON, and KiCad-rendered PDF/SVG artifacts with blank-output detection, object counts, sheet
  bounds, overlap count, unreadable-text count, floating-symbol detection, and production-quality
  scores for intent, netlist parity, KiCad ERC, PCB handoff, visual QA, and review artifacts.
- `pcb schematic pcb-readiness` passes before PCB handoff; missing or placeholder production
  footprints block the workflow, while MPN gaps are reported for BOM cleanup.
- Bundle locks and source fingerprints are retained with the project.
- Human GUI review uses browser KiCad only as an optional local review surface, not as the primary agent workflow.

## MCP Parity

The MCP server exposes the same agent-safe operations for connected agents:

- `list_bundles`
- `inspect_bundle`
- `inspect_bundle_pattern`
- `plan_schematic_generation`
- `inspect_component_knowledge`
- `inspect_component_intelligence`
- `learn_reference_schematic_pattern`
- `search_reference_schematic_patterns`
- `inspect_reference_schematic_pattern`
- `resolve_schematic_reference`
- `resolve_schematic_symbols`
- `analyze_schematic_qa`
- `propose_schematic_qa_fixes`
- `preview_schematic_qa_repairs`
- `apply_schematic_qa_repairs`
- `draft_schematic_intent`
- `validate_schematic_intent`
- `preview_kicad_schematic`
- `write_kicad_schematic_preview`
- `validate_generated_schematic`
- `read_generated_schematic_artifacts`
- `inspect_schematic_pcb_readiness`
- `report_schematic_hierarchy`

Write-capable tools are confined to approved output roots. Validation tools return structured JSON
with stable findings, fingerprints, and artifact paths.
