# Evidence-based component selection

Component selection ranks approved-part candidates against explicit engineering constraints and time-stamped supply evidence. The engine does not search distributors or silently infer requirements; every changing market input is supplied as evidence and every stable device fact comes from an approved component record.

## Workflow

```bash
pcb component select fixtures/components/regulator-selection.v1.yaml
```

The MCP tool `rank_component_candidates` invokes the identical read-only application service. Neither interface approves parts, promotes library assets, or edits a design.

A selection request defines target quantity and currency, maximum evidence age, candidate component paths, package capability, lifecycle horizon, distributor observations, and constraints. Supported constraint fields cover electrical ratings, package dimensions and power, lifecycle, stock, unit price, lead time, and manufacturer identity.

## Hard constraints and scoring

Each constraint declares an operator, expected value, weight, rationale, and whether it is hard. Every candidate receives a score-breakdown row containing actual and expected values, pass/fail state, contribution, and explanation. Failed hard constraints always make the candidate ineligible; aggregate score can never override them.

Eligible candidates sort before ineligible candidates, followed by score, MOQ-aware total cost, and stable component identity. This deterministic ordering prevents input order from changing the decision.

## Evidence and risk

Supply evidence records source identity, observation time, supplier, stock, unit cost, currency, MOQ, and lead time. Evidence older than `maximumEvidenceAgeDays` produces `SUPPLY_EVIDENCE_STALE`. Currency mismatch and obsolete lifecycle state are explicit errors. Findings include stable codes, severity, evidence IDs, and remediation.

Selection output is decision evidence, not approval. The chosen component must still reference exact production-approved symbol, footprint, and 3D-model fingerprints through the [component governance workflow](component-and-library-governance.md).
