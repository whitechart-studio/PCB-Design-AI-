# Workspace boundary policy

PCB files and paths supplied through CLI or MCP are untrusted. Before a KiCad adapter reads a project, schematic, or board, the path passes through the shared workspace authorizer.

## Canonical path rules

- The configured workspace root is resolved to its canonical filesystem path.
- Existing read targets are resolved with `realpath`; missing files, traversal, absolute-path escape, and symlink escape are denied.
- Prospective write targets are resolved from their nearest existing canonical parent. This prevents a symlinked parent from redirecting output outside the workspace.
- Read permission does not imply write permission. Writes must also fall under an explicitly configured output root.

By default, `PCB_WORKSPACE` selects the workspace, `PCB_OUTPUT_ROOT` selects generated artifacts, and `PCB_KNOWLEDGE_ROOT` selects the governed knowledge store. They default to the current directory, `artifacts`, and `.pcb/knowledge`, respectively. The CLI command `pcb workspace check <path> --access read|write` reports the decision without weakening enforcement.

MCP does not expose a general-purpose path-probing tool. Its PCB operations enforce the same boundary internally, limiting both data disclosure and filesystem discovery.

Future mutating operations must authorize every destination immediately before an atomic write and must retain the existing preview, approval, validation, audit, and rollback controls.
