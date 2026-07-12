# PCB geometry, mechanics, and stack-up

The PCB foundation parses KiCad 9 boards into one versioned, read-only engineering model. Every object uses millimetres, retains source path and native UUID where available, and is tied to a SHA-256 source fingerprint.

## Board inspection

```bash
pcb board inspect design.kicad_pcb
```

The model covers layer declarations, nets, footprints, pads, tracks, vias, zones and keepouts, board graphics, groups, dimensions, net-class rule metadata, and physical stack-up. Unrecognized top-level constructs produce `PCB_UNSUPPORTED_SYNTAX`; they are never silently treated as normalized objects.

## Mechanical analysis

```bash
pcb board mechanical design.kicad_pcb --requirements enclosure.yaml
```

Mechanical analysis calculates the external bounds, area, thickness, closed-contour count, cutouts, mounting holes, keepouts, and fixed mechanical zones. Rectangles, circles, polygons, and connected line contours are supported. Open or missing outlines block approval. Optional enclosure requirements gate maximum width, height, thickness, and minimum footprint-origin edge clearance.

Area uses the largest closed contour as the primary outline, adds disjoint closed islands, and subtracts contained contours as cutouts. Coordinates use a 1 nm comparison tolerance (`0.000001 mm`) for line-chain closure. These assumptions are explicit in the structured result and test fixtures.

## Stack-up and impedance intent

```bash
pcb board stackup design.kicad_pcb \
  --intent impedance-intent.yaml \
  --profile fabricator-profile.yaml
```

Stack-up validation compares the declared finished thickness with the sum of copper, dielectric, and coating layers. It records materials, dielectric constants, loss tangent, copper thickness/weight, finish, and copper-layer count. Fabricator profiles gate layer count, finished thickness, laminate materials, finish, and thickness tolerance.

Impedance intent maps target impedance and tolerance to named net classes and existing copper layers. This stage verifies intent mapping only; it does not claim field-solver accuracy. Solver-backed geometry synthesis belongs to the deterministic design-rule phase.

MCP exposes the same read-only services as `inspect_board_geometry`, `analyze_board_mechanics`, and `analyze_board_stackup`.
