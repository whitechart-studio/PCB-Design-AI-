# KiCad capability discovery

`pcb doctor` calls the same application use case as the MCP `discover_capabilities` tool. It returns contract version `1.0` with runtime mode, executable, host platform, KiCad version support, probed command surfaces, derived features, library roots, diagnostics, remediation, and detection time.

Set `KICAD_CLI` to select an executable or the repository Docker wrapper. Set `KICAD_RUNTIME_MODE=container` when a custom wrapper name does not contain `docker`. Native library roots can be provided through `KICAD9_SYMBOL_DIR`, `KICAD9_FOOTPRINT_DIR`, `KICAD9_TEMPLATE_DIR`, and `KICAD9_3DMODEL_DIR`.

Statuses are `ready`, `degraded`, `unavailable`, and `incompatible`. Doctor exits with code `4` for unavailable or incompatible runtimes. Degraded runtimes remain queryable and include remediation diagnostics.
