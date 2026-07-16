# ADR 0008: Professional schematic compiler stack

Status: accepted

## Context

The compiler must produce deterministic, reviewable KiCad schematics without GUI automation. The
same workflow must support agent previews, workspace-confined writes, electrical checks, native
PDF/SVG export, PNG review images, and normalized ingestion of permitted reference schematics.

We evaluated:

- a custom placement and orthogonal-routing layer;
- ELK (`elkjs`) for block placement;
- Graphviz orthogonal edges;
- direct KiCad S-expression generation;
- SKiDL and tscircuit as alternate generators;
- KiCad SVG/PDF export with Poppler, resvg, sharp, Playwright, and ImageMagick for visual evidence.

The ESP32 intent, TI-style dual half-bridge intent, and existing hierarchical KiCad fixture served
as the prototypes. Direct generation was exercised through KiCad 9.0.9 PDF/SVG export and ERC.

## Decision

Use the following stack:

1. Keep `SchematicIntent` and the normalized schematic read model as the stable product contracts.
2. Use deterministic custom region placement, explicit sheet-region hints, and grid-based
   orthogonal wire-to-label routing in core.
3. Generate KiCad S-expressions directly in the adapter. KiCad remains the source of truth for file
   loading, ERC, PDF, and SVG behavior.
4. Use `kicad-cli sch export pdf` and `kicad-cli sch export svg` for native evidence.
5. Use Poppler `pdftoppm` for deterministic PNG review images.
6. Record SHA-256 fingerprints, dimensions, structural drawing counts, blank-export checks,
   diagonal-wire checks, text-size checks, and overlap findings in structured manifests.
7. Parse permitted reference `.kicad_sch` files into the normalized model and retain source,
   license, source hash, unsupported constructs, alignment, channel, and functional-block evidence.

## Rejected alternatives

- **ELK:** useful for generic block graphs, but it does not understand KiCad pin geometry, power
  symbols, label semantics, junction rules, title blocks, or ERC. It may be reconsidered only as an
  optional coarse block-placement assistant.
- **Graphviz:** orthogonal splines are presentation-oriented and are not a reliable electrical
  routing contract. Port placement, stable coordinates, and KiCad junction semantics remain weak.
- **SKiDL:** strong for Python-authored connectivity, but adopting a second intent language would
  weaken TypeScript contracts, deterministic manifests, and the existing CLI/MCP surface.
- **tscircuit:** promising for code-native electronics, but direct KiCad compatibility and
  long-term format control are more important for this product baseline.
- **Browser/Playwright rendering:** useful for dashboards, not authoritative for KiCad sheets.
- **sharp/resvg/ImageMagick as the primary renderer:** useful conversion tools, but they cannot
  prove that KiCad itself loaded and rendered the schematic. Poppler is retained only for PDF-to-PNG
  conversion after KiCad-native export.

## Consequences

- The project owns placement, annotation, and routing quality and must grow collision checks with
  fixtures.
- Direct S-expression support must be versioned and regression-tested against pinned KiCad.
- Native export is slower than pure SVG generation and requires KiCad plus Poppler in CI/Docker.
- The workflow is deterministic, headless, inspectable, and shared by CLI and MCP.
- Generated reference designs are engineering evidence, not automatically production-certified
  circuits.
