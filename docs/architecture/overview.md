# Architecture

```text
Engineer / MCP host
       │
  CLI / MCP transport       apps/*
       │
  Application service       packages/core
       │
  PcbAutomationPort
       │
  KiCad adapter             packages/adapter-kicad
       │
 kicad-cli / IPC API / files
```

Dependencies point inward. The core knows neither Commander nor MCP nor process spawning. Contracts are shared at system boundaries. Adapters translate vendor behavior into stable domain results.

## Package responsibilities

- `apps/cli`: human and automation-oriented command surface.
- `apps/mcp-server`: local stdio MCP transport and tool definitions.
- `packages/contracts`: input/output schemas and serialized types.
- `packages/core`: use cases, policy, domain errors, and ports.
- `packages/adapter-kicad`: KiCad discovery, file/report parsing, export mapping, and later IPC.
- `packages/infrastructure`: generic process, filesystem, workspace, logging, hashing, and transaction implementations.
- `packages/testing`: reusable fakes and conformance fixtures.

The MCP server uses the stable 1.x SDK line. Version 2 remains pre-stable as of this scaffold and should be adopted through an ADR after compatibility testing.
