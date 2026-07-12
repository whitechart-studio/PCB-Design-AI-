# Code Review Graph

> Generated from `architecture/code-review-graph.json`. Run `npm run crg:generate`; do not edit manually.

```mermaid
flowchart LR
  cli["cli\nmedium risk"]
  mcp_server["mcp-server\nhigh risk"]
  contracts["contracts\nhigh risk"]
  core["core\ncritical risk"]
  adapter_kicad["adapter-kicad\nhigh risk"]
  infrastructure["infrastructure\nhigh risk"]
  testing["testing\nlow risk"]
  cli --> core
  cli --> adapter_kicad
  cli --> infrastructure
  mcp_server --> contracts
  mcp_server --> core
  mcp_server --> adapter_kicad
  mcp_server --> infrastructure
  core --> contracts
  adapter_kicad --> contracts
  adapter_kicad --> core
  adapter_kicad --> infrastructure
  infrastructure --> contracts
  infrastructure --> core
```

## Review matrix

| Node | Path | Kind | Risk | Review group | Direct dependencies | Downstream impact |
| --- | --- | --- | --- | --- | --- | --- |
| cli | `apps/cli` | application | medium | delivery | core, adapter-kicad, infrastructure | none |
| mcp-server | `apps/mcp-server` | application | high | delivery-security | contracts, core, adapter-kicad, infrastructure | none |
| contracts | `packages/contracts` | boundary | high | architecture | none | mcp-server, core, adapter-kicad, infrastructure |
| core | `packages/core` | domain | critical | architecture-engineering | contracts | cli, mcp-server, adapter-kicad, infrastructure |
| adapter-kicad | `packages/adapter-kicad` | adapter | high | kicad | contracts, core, infrastructure | cli, mcp-server |
| infrastructure | `packages/infrastructure` | infrastructure | high | platform-security | contracts, core | cli, mcp-server, adapter-kicad |
| testing | `packages/testing` | testing | low | quality | none | none |

## Required checks

- `dependency-audit`
- `verify (20)`
- `verify (22)`

## Review rule

A change must be reviewed at the highest risk level among the changed node and all affected downstream nodes. Changes to contracts, core, infrastructure, trust boundaries, or mutation behavior require architecture and security review.
