# Schematic patterns and writer

Schematic patterns expand common support-circuit intent into `SchematicIntent`. The KiCad writer
then turns valid intent into deterministic `.kicad_sch` files for review and downstream validation.

## Pattern discovery

```bash
pcb schematic patterns list
pcb schematic patterns explain pull-up
pcb schematic patterns explain buck-regulator
```

## Draft a pull-up

First ingest the project symbol knowledge needed by the resolver and pattern expander:

```bash
pcb kb ingest-symbols path/to/project-symbols.kicad_sym
pcb kb inspect-symbol Device:R
pcb kb inspect-intelligence Device:R
```

Then draft a pull-up intent:

```bash
pcb schematic draft --pattern pull-up --target MCU:ESP32.EN --rail 3V3 --value 10k
```

Pattern drafting returns `SchematicIntent` plus the same validation report used by
`pcb schematic intent validate`.

Ingested KiCad symbols should include pin `(at ...)` and `length` geometry. The catalog preserves
pin position, angle, connection point, hidden state, and derived symbol bounds so agents can place
and wire real symbols instead of guessed boxes. `inspect-intelligence` reports
`COMPONENT_INTELLIGENCE_PIN_GEOMETRY_MISSING` when older or incomplete symbols do not expose usable
pin geometry.

Use `pcb schematic resolve-symbols path/to/intent.yaml` after drafting or editing intent. The
resolver accepts exact catalog IDs, KiCad library IDs, and unambiguous symbol aliases. A populated
catalog blocks missing or ambiguous component symbols before KiCad files are written; an empty
catalog remains a warning so early projects can still preview structure while they ingest libraries.
When a component resolves to a real KiCad symbol, every intent pin must exist on that symbol. Pin
mismatches are blocking errors because the writer must not create fallback pins on top of a real
library symbol.

## Learn from reference schematics

Agents can mine known-good KiCad schematics into deterministic reference-pattern evidence:

```bash
pcb kb learn-reference-schematic references/ti-half-bridge.kicad_sch
pcb kb search-reference-patterns LMG1210
pcb kb inspect-reference-pattern <pattern-id>
```

The learned record stores the source path/hash, component families, inferred net domains, hierarchy
depth, cross-sheet net count, object counts, and validation findings. This gives the agent context
for TI-style or manufacturer-style schematic idioms without copying a reference schematic wholesale.
The current learner is intentionally descriptive: it summarizes repeatable evidence for future
bundle authoring and prompt-time reasoning, but it does not yet synthesize a new `SchematicIntent`
from the learned record.

## Draft a buck regulator

Equation-aware regulator drafting requires component intelligence, not only a KiCad symbol. Agents
should first query the governed pin roles and support-circuit requirements:

```bash
pcb kb inspect-intelligence Regulator:TPS62933
```

Then draft the support circuit with explicit units:

```bash
pcb schematic draft --pattern buck-regulator --target Regulator:TPS62933 --vin 24V --vout 5V --iout 2A --frequency 1MHz
```

The first power slice generates the regulator, input and output capacitors, inductor, feedback
divider, optional bootstrap capacitor, and enable tying when those pin roles are present. The draft
includes equation IDs, source IDs, assumptions, component values, layout hints, and approval gates.
Missing support-circuit intelligence or ambiguous component identity blocks generation.

## Write KiCad

```bash
pcb schematic intent validate fixtures/schematic-intent/valid.v1.yaml
pcb schematic resolve-symbols fixtures/schematic-intent/valid.v1.yaml
pcb schematic preview-kicad fixtures/schematic-intent/valid.v1.yaml --production
pcb schematic write-kicad fixtures/schematic-intent/valid.v1.yaml --out artifacts/generated --production
pcb schematic inspect artifacts/generated/main.kicad_sch
```

The writer is intentionally conservative. It emits simple symbol placements, global labels, and
wire-to-label segments that are easy to parse and diff. Layout aesthetics can improve later, but
connectivity must remain the authority.

`preview-kicad` returns the sheet hierarchy, component/net/connection counts, placement plan, wiring
plan, hierarchy port plan, structural findings, and a `productionQuality` score before any file
write. `write-kicad` uses the same preview internally, passes that
placement/wiring/hierarchy/quality contract into the KiCad writer, and refuses invalid intent or
unsafe sheet structure before creating files.

## Layout and wiring preview

The preview is the agent-facing contract for professional schematic readability before the KiCad
writer mutates files:

- `placementPlan.componentPlacements` assigns each component to a deterministic grid coordinate and
  schematic region such as `left-edge`, `center-control`, `right-output`, `top-rail`, or
  `bottom-ground`. When a component resolves against the KiCad symbol catalog, the placement also
  carries the resolved symbol ID, library ID, symbol-bounds-derived size, and every catalog pin's
  relative connection point, angle, length, and graphic end. Existing `layoutHints` are applied
  before validation: `sheet-region` can pin exact preview coordinates, `left-to-right-flow` can
  force ordered block flow, and `relative-placement` can place support parts from an anchor
  component. Placement validation fails closed when a hinted or generated component extends outside
  the usable drawing frame for the selected paper size.
- `wiringPlan.netRoutes` chooses the visual representation for each net: orthogonal wire segments,
  local/global labels, power symbols, ground symbols, or intentionally empty no-connect nets.
- `wiringPlan.noConnects` lists explicit no-connect pin markers that the writer must preserve for
  ERC-compatible output.
- `hierarchyPlan.sheetPorts` lists deterministic parent/child sheet pins for nets that cross sheet
  boundaries, including direction, side, and generated coordinates. Input-like ports are placed on
  the left edge; bidirectional and output-like ports are placed on the right edge.
- Preview findings include blocking placement overlap and required-net connectivity checks before
  schematic generation.
- `productionQuality` scores intent semantics, title block metadata, symbol geometry, placement,
  routing, hierarchy, and PCB handoff. Each category must meet the default threshold of 70 for the
  preview to be considered production-ready, even when the KiCad file itself is syntactically valid.
  When `--production` is used, complete catalog-backed symbol and pin geometry is also required.
  Fallback intent-generated geometry is allowed for draft previews but becomes
  `SCH_SYMBOL_GEOMETRY_REQUIRED` in production mode.

The KiCad writer consumes the preview plan when it emits `.kicad_sch` files. Components are written
at the preview coordinates, route labels follow the selected local/global/power/ground style, and
intent pins marked `noConnect` become explicit KiCad no-connect markers. If catalog-backed pin
geometry is present, embedded library symbols and wire endpoints use those KiCad pin coordinates
instead of generated fallback pin positions. Label stubs are placed outward from the catalog pin
angle, so left, right, top, and bottom pins get readable local wiring. Domain metadata is emitted as
deterministic hidden schematic text so downstream visual QA can distinguish power, ground, and
signal labels without changing netlist parsing.

## Drawing sheet metadata

`SchematicIntent.drawingSheet` carries deterministic release metadata for generated KiCad sheets:

- `paper`, `title`, `revision`, `date`, and `company` map to KiCad paper/title-block fields.
- `engineer`, `project`, `sourceRevision`, `template`, and custom `fields` map to deterministic
  KiCad title-block comments.
- `preview-kicad` reports `drawingSheet.requiredFieldsPresent` and warns when `revision`, `date`,
  or `engineer` are missing.
- `write-kicad` emits the same metadata into every generated sheet so PDF/SVG exports inherit a
  professional title block and stable page numbering.
- Generated sheet files also record sheet name, sheet page, sheet count, source revision, project,
  engineer, and worksheet template metadata in deterministic title-block comments.

Hierarchical intent writes one `.kicad_sch` per sheet. Each parent sheet contains deterministic
child-sheet declarations for its immediate children. Nets that cross a parent/child boundary produce
sheet pins on the parent symbol, short parent-side wire/label stubs, and matching child-side
hierarchical labels. This is a structural hierarchy guarantee for CLI generation and validation; it
does not yet claim full manual schematic aesthetics for dense professional sheets.

Generated schematic validation writes visual QA evidence to `schematic-visual-qa.json` alongside the
review SVG, BOM JSON, manifest, and KiCad-rendered `schematic.pdf` plus sheet SVG exports when the
KiCad CLI runtime is configured. The report records schematic object counts, drawing bounds,
blank-output detection, overlap count, unreadable-text count, floating-symbol count, production
quality categories, render artifact fingerprints, and findings. Blank visual models, symbols
without drawn wire/label connectivity, failed PDF/SVG export, or production-quality categories below
70 fail the generated-schematic gate before PCB handoff.
