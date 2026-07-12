# Design specifications and policy profiles

The requirements subsystem converts JSON or YAML engineering intent into a versioned, normalized specification. The policy subsystem layers organization, compliance, manufacturer, fabricator, and assembler rules into one auditable effective policy.

## Specification model

Contract version 1 covers electrical rails and power, interfaces, environmental limits, mechanical size, compliance, cost, lifecycle, and manufacturing capability. Omitted sections receive explicit defaults in the validated output; downstream tools never have to infer an absent default.

Physical quantities use `{ "value": number, "unit": string }`. Supported electrical, frequency, resistance, length, power, and temperature units normalize to `V`, `A`, `Hz`, `ohm`, `mm`, `W`, and `C`. For example, `3300 mV` becomes `3.3 V`, `6 mil` becomes `0.1524 mm`, and `2 in` becomes `50.8 mm`. Validation rejects incompatible dimensions and reports the exact schema path.

```bash
pcb requirements validate fixtures/requirements/reference-specification.v1.yaml
```

## Policy resolution

Each profile has a stable identity, source version, kind, precedence integer, and path-addressed settings. Higher precedence wins. Profile identity provides deterministic ordering when precedence is equal.

If equal-precedence profiles assign different values to the same path, resolution returns `conflicted`, omits the unsafe effective value, lists every conflicting profile and value, and the CLI exits with engineering-validation code 5. Lower-precedence differences are valid overrides and remain in the audit trail.

```bash
pcb policy resolve \
  fixtures/requirements/organization-policy.v1.json \
  fixtures/requirements/fabricator-policy.v1.yaml
```

The result includes selected settings, source profile versions, conflicts, and selected/overridden/conflict audit events. Exporting this JSON preserves the complete policy decision record.

## Security and MCP

All documents are canonicalized within `PCB_WORKSPACE`; traversal and symlink escape are denied. JSON and YAML parsing rejects malformed syntax and duplicate YAML keys. MCP exposes only read-and-resolve tools, with at most 20 profiles per invocation; it does not edit specifications or policy files.
