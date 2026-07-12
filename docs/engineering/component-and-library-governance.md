# Component and Library Governance

Approved parts are governed records, not loose library references. A production component record must identify the commercial part, the engineering evidence behind it, the exact symbol, footprint, and 3D model revisions, and the alternates that are safe to use.

## Approved Part Record

The v1 component record captures:

- Stable component identity and internal part number.
- Manufacturer name and manufacturer part number.
- Datasheet source identity for traceability into the knowledge catalog.
- Lifecycle state: `active`, `not-recommended`, `last-time-buy`, or `obsolete`.
- Normalized electrical, thermal, or mechanical ratings using the shared engineering quantity contract.
- Derating rules with rationale.
- Sourcing evidence by supplier, supplier part number, and region.
- Exact symbol, footprint, and 3D model asset references.
- Alternate components with explicit pinout, footprint, electrical, and firmware compatibility.

Alternates may be compatible with limits, but every limit must be documented as a constraint. This prevents an alternate from appearing drop-in safe when it requires layout, firmware, sourcing, or operating-condition review.

## Library Promotion States

Each symbol, footprint, and 3D model asset moves through the same controlled lifecycle:

```text
vendor -> staging -> reviewed -> production-approved -> deprecated
```

Assets can also be deprecated from `staging` or `reviewed` when a review uncovers a defect before production approval.

Promotion requests require:

- Asset id, revision, and SHA-256 fingerprint.
- Source and target state.
- Reviewer identity.
- Reason for the transition.
- Evidence ids from validation or engineering review.
- Review timestamp with timezone offset.

## Exact Fingerprint Rule

Production eligibility is exact. A component is eligible only when its symbol, footprint, and 3D model are all `production-approved` at the same revision and fingerprint referenced by the component record.

If an asset revision or fingerprint changes, the previous approval does not carry forward. The changed asset restarts from `vendor`, then must pass through `staging` and `reviewed` before becoming production-approved again.

## Audit Trail

The local promotion registry is stored at `.pcb/governance/promotions.json` by default. Every promotion event includes the previous event hash for that asset and its own SHA-256 event hash. On read, the registry is verified before it is trusted. A broken chain or edited event fails as `ENGINEERING_VALIDATION_FAILED`.

The store writes with a temporary file and atomic rename so interrupted writes do not leave partially written JSON as trusted governance state.

## CLI and MCP Policy

The CLI supports both reads and explicit local mutations:

- `pcb component inspect <path>`
- `pcb component eligibility <path>`
- `pcb library validate <manifest>`
- `pcb library promote --input '<json>'`
- `pcb library governance`

The MCP server is intentionally read-only for component and library governance:

- `inspect_component_record`
- `check_component_eligibility`
- `list_library_governance`

Promotion remains a deliberate CLI operation so an agent can inspect and recommend, but cannot silently approve production library assets through MCP.
