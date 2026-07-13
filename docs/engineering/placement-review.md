# Placement analysis and guarded proposals

Placement review uses explicit versioned component envelopes because normalized KiCad courtyard primitives are not yet available. Profiles define component roles, functional groups, fixed status, orientation, height, preferred regions, assembly/rework clearance, and proximity or isolation relationships.

The analyzer reports board-edge and nearest-envelope clearance, collisions, height, orientation, connector/region access, group spread, decoupling distance, signal flow, thermal separation, and noise isolation. Every finding links to component references and includes its measurement, limit, rationale, confidence, and remediation. Units are millimetres and assumptions are included in every report.

```sh
pcb board placement analyze board.kicad_pcb --profile placement-profile.yaml
pcb board placement propose board.kicad_pcb --profile placement-profile.yaml
```

Proposals are deterministic grid searches. Fixed components never move; all proposed moves include a semantic position/rotation diff, collision evidence, rationale, confidence, and a content hash. The command is deliberately read-only: `approvalRequired` is always true and `applyAvailable` remains false until the transaction coordinator provides preview, authorization, atomic apply, validation, audit, and rollback.

The MCP tools `analyze_component_placement` and `propose_component_placement` expose the same read-only core service.
