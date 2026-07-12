# Repository layout

The repository is organized around dependency direction and engineering ownership.

- `apps/` contains delivery mechanisms only: the human CLI and MCP server.
- `packages/contracts/` owns serialized, versioned boundary schemas.
- `packages/core/` owns domain and application behavior and imports no vendor technology.
- `packages/adapter-kicad/` translates KiCad CLI, files, reports, and IPC into core ports.
- `packages/infrastructure/` owns generic filesystem, process, workspace, logging, hashing, and transaction implementations.
- `packages/testing/` owns reusable builders, fakes, matchers, and fixture helpers.
- `schemas/` contains portable JSON schemas; `profiles/` contains versioned engineering policies.
- `fixtures/` contains reviewed source fixtures; `tests/` contains cross-package validation.
- `examples/` contains user-facing reference projects.
- `infra/` contains container and deployment assets; `tools/` contains repository maintenance utilities.

## Dependency rule

Applications depend on application services. Application services depend on domain contracts and ports. Infrastructure and KiCad adapters implement those ports. The core never imports Commander, MCP, KiCad, Docker, Node process APIs, or filesystem implementations.

## Test placement

Unit tests remain beside their implementation. Package integration tests live in package-level `test/` directories. Cross-package integration, conformance, security, performance, and end-to-end suites live under root `tests/`. Generated outputs are temporary unless explicitly reviewed as golden fixtures.
