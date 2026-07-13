# Lifecycle Readiness

The lifecycle readiness gate is the final closeout check for the agent-first PCB
engineering workflow. It does not run KiCad or publish artifacts. It validates
that the reviewed CLI commands, MCP tools, evidence files, reference design,
documentation, and release matrix are present and explicitly tied to the
end-to-end lifecycle.

Run it from the workspace root:

```sh
pcb lifecycle readiness fixtures/lifecycle/readiness.v1.yaml
```

The report is versioned, deterministic, and includes a `sha256:` report hash.
Failures are actionable findings such as missing evidence paths, unknown MCP
tools, or unsafe workspace-write stages without preview, approval, atomic apply,
validation, audit, and rollback controls.

This gate is intentionally manifest-driven. Individual gates still own deep
validation:

- `pcb quality fixture-matrix` validates real KiCad fixtures and compatibility.
- `pcb quality reference-design` validates no-manual-surgery reference workflow evidence.
- `pcb security harden` validates the threat model and hardening controls.
- `pcb ops release-plan` validates package, checksum, SBOM, provenance, smoke, and rollback evidence.

The readiness manifest binds those gates into one auditable answer for the
epic-level question: can an agent traverse requirements through manufacturing
release without a GUI-only schematic bottleneck or ungoverned file mutation?
