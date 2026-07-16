# KiCad end-to-end tests

`npm run test:e2e:kicad` runs the pinned KiCad 9.0.9 container against the committed four-layer reference board and generated schematic fixtures. It executes schematic PDF/SVG export, schematic ERC, real board DRC, Gerber export, and Excellon drill export, validates the resulting report and artifact families, and writes checksummed evidence under `artifacts/e2e/kicad`.

Live IPC testing additionally requires a running PCB Editor with its API server enabled and an authenticated `KICAD_API_SOCKET`/`KICAD_API_TOKEN` pair. KiCad 9 and 10 IPC are GUI-only; headless IPC is not advertised for those versions.
