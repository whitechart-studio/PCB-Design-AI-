# Knowledge bundles

Knowledge bundles are versioned engineering libraries. They extend ordinary EDA libraries with
source provenance, trust state, component summaries, patterns, rules, and reproducible lockfiles.

## Trust States

- `imported`: copied from an external source, not yet interpreted.
- `parsed`: structurally parsed by the platform.
- `reviewed`: checked by engineering review for intended use.
- `production-approved`: eligible for build-ready generation.
- `deprecated`: retained for reproducibility, not preferred for new work.
- `revoked`: blocked for future build-ready generation.

Agents may search broad imported knowledge, but build-ready schematic generation must respect trust
state and project policy.

## Schematic QA Layer

Knowledge bundles also drive the schematic QA layer. The QA command reads a `SchematicIntent`,
loads an optional manufacturer bundle pattern, infers pin roles from bundle component intelligence,
and checks whether the declared connections match the required symbol, net, and support-circuit
roles.

```bash
pcb schematic qa analyze fixtures/schematic-intent/lmg1210-half-bridge.yaml \
  --bundle bundle:official-manufacturer-schematic-starter \
  --pattern pattern:ti-lmg1210-half-bridge

pcb schematic qa propose fixtures/schematic-intent/lmg1210-half-bridge.yaml \
  --bundle bundle:official-manufacturer-schematic-starter \
  --pattern pattern:ti-lmg1210-half-bridge

pcb schematic qa repair preview fixtures/schematic-intent/lmg1210-half-bridge.yaml \
  --output artifacts/qa/lmg1210-repaired.json \
  --proposals proposal:component-u1:bootstrap-cap \
  --bundle bundle:official-manufacturer-schematic-starter \
  --pattern pattern:ti-lmg1210-half-bridge

pcb schematic qa repair apply fixtures/schematic-intent/lmg1210-half-bridge.yaml \
  --output artifacts/qa/lmg1210-repaired.json \
  --proposals proposal:component-u1:bootstrap-cap \
  --bundle bundle:official-manufacturer-schematic-starter \
  --pattern pattern:ti-lmg1210-half-bridge \
  --approve sha256:<exact-plan-hash> \
  --approved-by <reviewer>
```

`analyze` is read-only and returns pin-to-net inference, bundle-rule findings, and support-circuit
risks before KiCad files are generated. `propose` is also read-only: it returns explicit,
approval-required operations such as connecting a pin to an existing net or adding a required
support component, but it never rewires the intent by itself.

`repair preview` applies only explicitly selected proposals to an in-memory copy, reruns QA, and
returns deterministic input, output, and plan hashes. `repair apply` writes a new JSON intent only
when the caller supplies that exact plan hash and an approver identity. It refuses to overwrite the
source intent. Connection moves are currently actionable; component-creation proposals fail closed
until governed symbol, footprint, pin, and sheet bindings are available.

## CLI

```bash
pcb bundle install fixtures/bundles/ti-power-demo.v1.yaml
pcb bundle list
pcb bundle inspect bundle:ti-power-demo
pcb bundle inspect-pattern bundle:ti-power-demo pattern:half-bridge-gate-driver
pcb bundle sources bundle:ti-power-demo
pcb bundle update fixtures/bundles/ti-power-demo.v2.yaml
pcb bundle update fixtures/bundles/ti-power-demo.v2.yaml --approve
pcb bundle diff bundle:ti-power-demo@2026.07.13 bundle:ti-power-demo@2026.08.01
pcb bundle impact bundle:ti-power-demo@2026.08.01 --project fixtures/schematic-intent/valid.v1.yaml
pcb bundle lock
```

The lockfile pins installed bundle IDs, versions, trust states, domains, and manifest hashes. Future
bundle update/diff work must never mutate a project's lockfile silently.

## TI source provenance

TI power bundles use ordinary bundle source records with vendor-specific metadata: `publisher`,
`documentId`, `url`, optional `localPath`, retrieval time, license/access, trust state, and a
`sha256:` checksum. Component, pattern, rule, layout, support-circuit, and changelog claims cite
source IDs. Production-approved bundles fail closed when cited sources are missing or not
content-addressed.

`pcb bundle sources` shows each governed source and the components, patterns, and rules citing it.
`pcb bundle update` previews a diff by default; `--approve` is required before the update is
installed. `pcb bundle impact` scans an intent or project manifest for affected component IDs,
pattern IDs, source IDs, and schematic intent IDs.

## Manufacturer schematic patterns

Bundle patterns can carry schematic-generation grammar beyond a pattern name:

- `requiredSymbols`: component roles, optional candidate component IDs, and required pin roles.
- `requiredNets`: named or role-based nets that must exist in the generated intent.
- `generatedComponents`: passives, bootstrap parts, filters, connectors, or repeated blocks the
  pattern expects the generator to create.
- `placementHints`: citation-backed layout/drawing cautions that should become schematic notes and
  later PCB placement constraints.
- `validationRules`: citation-backed checks that must pass before PCB handoff.
- `drawingHints`: sheet titles, block order, and repeated-channel alignment preferences.

`pcb bundle inspect-pattern` returns the pattern plus citation coverage and findings. Missing source
records are blocking errors. Missing top-level citations, missing symbol requirements, or missing
validation rules are warnings so draft bundles can still be inspected before they are promoted.

## Official Manufacturer Starter Bundle

`fixtures/bundles/official-manufacturer-schematic-starter.v1.yaml` is the first
multi-manufacturer bundle for agent-driven schematic generation. It captures official-source
starting points for TI power stages, Microchip charger circuits, Analog Devices high-speed
comparators, ST and NXP MCU support envelopes, and Infineon gate-driver layout guidance.

```bash
pcb bundle install fixtures/bundles/official-manufacturer-schematic-starter.v1.yaml
pcb bundle inspect bundle:official-manufacturer-schematic-starter
pcb bundle inspect-pattern bundle:official-manufacturer-schematic-starter pattern:ti-lmg1210-half-bridge
pcb bundle inspect-pattern bundle:official-manufacturer-schematic-starter pattern:microchip-mcp73831-single-cell-charger
```

The bundle is intentionally `reviewed`, not `production-approved`. Its sources are official web
pages and public design resources, but production approval requires locked local PDFs or CAD assets
with checksums, package-specific KiCad symbol geometry, and design-rule acceptance tests for each
target circuit family. Agents may use the patterns for planning, schematic intent drafting, and
review guidance; build-ready generation must still require catalog geometry and a project policy
that allows the selected bundle trust state.
