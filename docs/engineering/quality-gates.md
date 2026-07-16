# Quality gates

The quality gate service validates committed manifests for three release-readiness checks:

- `pcb quality fixture-matrix fixtures/quality/kicad-compatibility-matrix.v1.yaml`
- `pcb quality reference-design examples/reference-design/reference-workflow.v1.yaml`
- `pcb quality performance-budgets fixtures/quality/performance-budgets.v1.yaml`

The MCP equivalents are `validate_quality_fixture_matrix`, `validate_reference_design_workflow`, and `check_performance_budgets`.

Fixture matrix manifests require license-safe provenance, reviewed regeneration commands, drift checks scoped to each fixture path, and a digest-pinned Docker runtime. Reference design manifests require the workflow to begin from a specification, cover all lifecycle stages, avoid manual file surgery, and publish final package plus traceability evidence. Performance budget manifests identify the fixture and environment, then fail when recorded duration, memory, or cancellation responsiveness exceeds reviewed budgets.

The mandatory production policy, compatibility lifecycle, security thresholds, retained evidence, and time-limited exception process are defined in [Production compatibility and quality gates](../operations/production-gates.md). These gates use glob-based production coverage so adding an untested production file lowers coverage rather than escaping the denominator.
