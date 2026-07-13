# Diagnostics and Distribution

Operations diagnostics are read-only and protocol-clean for MCP stdio. The CLI command is:

```sh
pcb ops diagnostics --correlation-id local-check --env HOME,PATH,NPM_TOKEN
```

Environment values are never dumped raw. Secret-looking keys become `[redacted-secret]`; path-like keys become `[redacted-path]`; other keys report only set/unset state. Diagnostics include package versions, binary names, a correlation ID, and collection timing.

Distribution release plans are reviewed manifests:

```sh
pcb ops release-plan fixtures/distribution/release-plan.v1.yaml
```

The gate checks CLI and MCP package manifests, container evidence, signed artifacts, checksums, SBOM, provenance, fresh-machine smoke tests, rollback documentation, and least-privilege CI permissions. The MCP equivalents are `collect_operations_diagnostics` and `validate_distribution_release_plan`.

Install and lifecycle instructions are in [Installing distributions](installing-distributions.md). The protected publication, verification, and revocation process is in [Production releases](releasing.md).
