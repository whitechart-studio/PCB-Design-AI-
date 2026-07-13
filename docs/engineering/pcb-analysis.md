# PCB routing, power, thermal, and EMC analysis

The read-only board analysis engine combines issues #30 and #31 behind one governed profile and one normalized geometry pass. It reports per-net length, width range, via count, pads, layers, conservative current capacity, and estimated temperature rise. Findings cite source geometry identifiers and separate direct geometry, engineering estimates, and evidence gaps.

Checks cover unrouted multi-pad nets, neck-downs, via usage, governed length, voltage-spacing screening, sensitive-domain separation, current capacity, temperature rise, fast/sensitive routing near edges, loop-area proxy, declared reference nets, and normalized reference-zone evidence. Zone outlines are reported as an evidence gap because they cannot prove native filled-copper islands or stitching continuity. Reports never mutate KiCad files.

The current/temperature calculation is an IPC-2221-style screening estimate using the narrowest routed segment and minimum declared copper weight. Loop area is a route bounding-box proxy. Return-path continuity is inferred from normalized zone and layer evidence; native KiCad zone-fill inspection and solver-backed SI/thermal evidence remain required for production sign-off.

```sh
pcb board analyze board.kicad_pcb --profile board-analysis-profile.yaml
```

The equivalent read-only MCP tool is `analyze_board_signals`.
