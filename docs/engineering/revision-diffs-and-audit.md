# Revision diffs and audit metadata

Semantic revision diffs compare design meaning instead of file formatting. The first guarded-editing
slice is read-only: it does not apply changes, but it gives agents deterministic evidence before a
future preview/approve/apply coordinator mutates files.

## CLI

```bash
pcb revision diff before.kicad_sch after.kicad_sch --kind schematic --actor agent:codex
pcb revision diff before.kicad_pcb after.kicad_pcb --kind board --idempotency-key idem:release-check
```

Reports classify additions, removals, and changes across schematic components/nets and board
footprints, nets, routing, zones, geometry, and rules. Stable match keys explain how objects were
paired, while hashes prove what changed.

## Audit and Idempotency

Every diff includes a versioned audit event with:

- actor, correlation ID, and idempotency key
- redacted request metadata
- before/after source fingerprints
- tool version
- tamper-evident event hash

Retries with the same source fingerprints and idempotency key produce the same audit identity.
Token-like request fields are removed or redacted before audit metadata is returned.

## MCP

Agents can call `diff_design_revisions` with `kind: "schematic"` or `kind: "board"`. The tool is
read-only and bounded by the standard MCP text output limit. Future mutating editing tools should
use these reports as preview evidence before approval and apply steps.
