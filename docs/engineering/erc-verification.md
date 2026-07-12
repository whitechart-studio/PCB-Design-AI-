# ERC verification

The verification layer combines KiCad's authoritative ERC JSON with deterministic engineering checks over the normalized schematic model. Both paths are read-only, workspace-confined, and return versioned findings with stable IDs, severity, rule, affected objects, positions, remediation, and source provenance.

## KiCad ERC

```bash
pcb check erc design.kicad_sch --fail-on error
pcb check erc design.kicad_sch --fail-on warning
pcb check erc design.kicad_sch --fail-on never
```

KiCad reports are generated in a unique operating-system temporary file. The adapter parses the report and deletes it in a `finally` block on success, violations, malformed output, tool failure, cancellation, or timeout. Error, warning, excluded/ignored, empty-item, positioned-item, and multi-item records are normalized. The original KiCad schema, version, coordinate units, and report source remain in `provenance`.

## Engineering ERC

```bash
pcb check engineering-erc design.kicad_sch
pcb check engineering-erc design.kicad_sch --policy engineering-erc.yaml
```

The rule set detects floating inputs, missing IC decoupling, missing or out-of-policy bus pull-ups, missing high-risk interface protection, and absent voltage/power-rating evidence. Findings distinguish direct topology evidence from missing metadata; calculations and thresholds are explicit.

Policy files control `failOn`, pull-up resistance bounds, and suppressions. Every suppression must match both a finding code and exact object scope and include a justification of at least ten characters. Suppressed findings remain in the report as informational, excluded evidence.

The MCP operations `run_erc` and `run_engineering_erc` expose the same behavior. MCP remains read-only and returns structured results rather than raw tool output.
