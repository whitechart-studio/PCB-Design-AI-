# Governed MCP surface and project resources

The MCP server exposes the same application services as the CLI while making effects, limits, and artifact provenance explicit. The versioned capability document is available through `get_mcp_surface` and `pcb mcp surface`.

## Protocol boundary

- MCP runs over local standard input/output only. Remote transport is disabled.
- Every registered tool must exist in the versioned catalog. Registration fails closed when a tool has no catalog entry.
- Tool descriptions state whether an operation is read-only, changes session state, or writes validated artifacts inside an approved workspace output root.
- MCP annotations publish the same effect classification. All tools are closed-world and non-destructive; workspace-write tools are not marked read-only.
- Every serialized tool result is limited to 256 KiB. Larger artifacts must be exposed through a project-session resource.
- Long-running workspace-write tools publish start and completion progress when the client supplies an MCP progress token.
- `pcb_engineering_workflow` is a bounded, read-only prompt for planning evidence, validation, approval, and artifact-provenance gates.

## Project sessions

A session manifest activates a reviewed set of workspace artifacts without exposing arbitrary filesystem reads. Each manifest is schema-versioned and contains a strict session identifier, project name, source revision, and one to 100 resources. Every resource records:

- a stable kind and identifier;
- title, media type, and MIME type;
- workspace-relative source path;
- exact byte count and SHA-256 digest;
- source revision and producing tool version.

The server verifies every file before activating a session. Duplicate resource identities, revision mismatches, invalid manifests, missing sessions, and unknown resources produce stable contract errors. Reads verify content again, so a file changed after activation fails with `ENGINEERING_VALIDATION_FAILED` instead of returning stale data.

Activated resources use this stable URI shape:

```text
pcb://session/{sessionId}/{kind}/{id}
```

Supported kinds are `summary`, `requirements`, `decisions`, `report`, `rendering`, `manifest`, and `release`. Text resources are returned inline only up to 256 KiB. Binary resources may be declared up to 1 GiB, but are never embedded and never reveal their filesystem path; reads return a JSON safe reference containing the URI, MIME type, digest, byte count, source revision, and tool version.

## CLI inspection

Inspect the public surface and validate a session manifest without starting an MCP client:

```bash
pcb mcp surface
pcb mcp session inspect fixtures/mcp/session/session.yaml
```

The inspection result is deterministic: resources are URI-sorted and the session hash is calculated from a canonical representation of the complete manifest. CLI and MCP use the same `ProjectSessionService`, schemas, workspace authorization, digest verification, and error contracts.

## Operational flow

1. Generate engineering reports or release artifacts through governed tools.
2. Review the artifacts and create a manifest with exact sizes, hashes, revision, and tool version.
3. Call `open_project_session` with the workspace-relative manifest path.
4. List or read only the resulting `pcb://session/...` resources.
5. Regenerate and re-review the manifest whenever any artifact changes.

The session is intentionally process-local and read-only. It does not create authorization for new writes, remote access, arbitrary paths, or automatic design changes.
