# CLI conventions

Commands follow noun-first grouping: `pcb project inspect`, `pcb schematic inspect`, `pcb board inspect`, `pcb check erc`, `pcb check drc`, `pcb export gerbers`, and `pcb release build`.

All commands must provide deterministic structured JSON, stable exit codes, protocol-clean stdout, diagnostics on stderr, and bounded execution. Common options are `--workspace`, `--output`, `--format`, `--timeout`, `--strict`, and `--correlation-id` where applicable.

Exit codes are reserved as follows: `0` success, `2` invalid request, `3` workspace violation, `4` capability unavailable, `5` engineering validation failed, `6` external tool failed, `7` timeout or cancellation, and `70` internal error.
