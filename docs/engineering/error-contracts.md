# Error contracts and compatibility

CLI and MCP failures use the versioned error envelope exported by `@pcb/contracts/v1`. The envelope contains a schema version, stable machine-readable code, human-readable message, optional remediation, correlation identifier, and optional structured details.

## Compatibility rules

- Consumers branch on `code`, never on message text.
- New optional fields and new error codes are additive changes within contract version 1.
- Readers accept unknown fields so newer producers remain compatible with older clients.
- Removing a field, changing its meaning, or making an optional field required needs a new major contract version and migration notes.
- Internal exceptions must be translated at an application boundary; stack traces and raw environment data are not public contract fields.

Stable categories cover invalid requests, workspace violations, missing capabilities, engineering validation failures, external-tool failures, timeouts, cancellation, output overflow, and unexpected internal failures. CLI exit codes remain documented separately in [CLI conventions](cli-conventions.md).

When a future version is introduced, publish old and new schemas concurrently for at least one supported release, document field and code mappings, and add golden compatibility tests before removing the old producer.
