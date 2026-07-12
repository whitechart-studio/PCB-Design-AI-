# Security model

PCB projects and MCP arguments are untrusted input.

## Baseline controls

- Spawn fixed executables with argument arrays and `shell: false`.
- Resolve paths before use and never interpret path contents as commands.
- Keep the local MCP transport on stdio; remote HTTP is out of scope until authentication, authorization, host validation, rate limits, and audit storage exist.
- Never emit secrets or environment dumps into MCP responses.
- Apply timeouts, cancellation, and independent output-size limits to every external process.
- Canonicalize every project path and enforce independent read and write authorization.
- Keep read-only inspection separate from mutating tools.

## Required mutation protocol

Every future design-changing command must: establish a workspace boundary, copy or snapshot inputs, generate a semantic diff, request explicit authorization, write atomically, rerun ERC/DRC, retain an audit record, and restore the snapshot on failure.
