# PCB Design Platform

Production-oriented KiCad automation delivered through one deterministic application core and two interfaces: the `pcb` CLI for engineers and the `pcb-mcp` server for AI clients.

## Status

The repository is an executable foundation. Project inspection, environment diagnostics, ERC, and DRC are the first vertical slice. Manufacturing exports, BOM normalization, revision comparison, policy profiles, and guarded editing belong to the roadmap.

## Requirements

- Node.js 20.12 or newer
- Docker Desktop, or KiCad 9 or newer with `kicad-cli` on `PATH`
- npm 10 or newer

## Start

```bash
npm install
npm run docker:kicad:build
npm run docker:kicad:doctor
npm run check
npm run build
KICAD_CLI=./tools/development/kicad-cli-docker node apps/cli/dist/main.js doctor
KICAD_CLI=./tools/development/kicad-cli-docker node apps/cli/dist/main.js inspect ./design.kicad_pro
node apps/mcp-server/dist/main.js
```

The container is pinned to KiCad 9.0.7 and runs without network access, Linux capabilities, privilege escalation, or a writable root filesystem. KiCad currently publishes this exact release image for `linux/amd64`, so Apple Silicon uses Docker's CPU emulation. `tools/development/kicad-cli-docker` mounts only the selected workspace and the host temporary directory. Set `PCB_WORKSPACE` if the CLI is launched outside the project being processed.

For a native installation, set `KICAD_CLI` when the executable is not on `PATH`. On macOS this is commonly `/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli`.

## Engineering guarantees

- CLI and MCP use identical application services.
- External processes never run through a shell.
- Public inputs and results have versionable Zod contracts.
- Machine output is JSON; diagnostics go to stderr.
- Strict TypeScript, linting, coverage gates, and CI are mandatory.
- Mutating operations must eventually implement preview, approval, atomic write, validation, and rollback.

See [architecture](docs/architecture/overview.md), [Code Review Graph](docs/architecture/code-review-graph.md), [repository layout](docs/architecture/repository-layout.md), [safe process execution](docs/engineering/process-execution.md), [workspace boundaries](docs/security/workspace-boundaries.md), [error contracts](docs/engineering/error-contracts.md), [support policy](docs/engineering/support-policy.md), [definition of done](docs/engineering/definition-of-done.md), [security model](docs/security/threat-model.md), and the [roadmap](docs/roadmap.md).

Start from the [PCB engineering handbook](docs/handbook.md) for installation, lifecycle concepts, command examples, MCP configuration, the agent-first schematic workflow, operations, security, troubleshooting links, and contribution guidance.

Runtime detection and remediation behavior are documented in [KiCad capability discovery](docs/engineering/capability-discovery.md).

Governed source ingestion, evidence requirements, decision provenance, CLI usage, and the read-only MCP boundary are documented in [engineering knowledge and provenance](docs/engineering/knowledge-and-provenance.md).

Normalized design specifications, unit handling, deterministic policy precedence, and conflict auditing are documented in [design specifications and policy profiles](docs/engineering/requirements-and-policy.md).

Functional blocks, typed ports, interfaces, power domains, requirement allocations, and schematic approval gates are documented in [hierarchical system architecture planning](docs/engineering/system-architecture-planning.md).

Symbol, footprint, pin–pad mapping, reasoned waivers, and 3D alignment validation are documented in [KiCad library validation](docs/engineering/library-validation.md).

Approved component records, alternate compatibility, library promotion states, exact fingerprint eligibility, and the governance audit trail are documented in [component and library governance](docs/engineering/component-and-library-governance.md).

Hierarchical KiCad parsing, normalized connectivity, stable net identity, engineering summaries, and CLI/MCP schematic queries are documented in the [schematic read model](docs/engineering/schematic-read-model.md).

Complete KiCad ERC JSON normalization, configurable release policy, engineering-level schematic rules, and scoped suppressions are documented in [ERC verification](docs/engineering/erc-verification.md).

Hard-constraint component ranking, score explanations, lifecycle risk, package capability, MOQ-aware cost, and supply-evidence freshness are documented in [component selection](docs/engineering/component-selection.md).

KiCad board parsing, mechanical dimensions and contours, enclosure checks, physical stack-up, impedance intent, and fabricator compatibility are documented in the [PCB foundation](docs/engineering/pcb-foundation.md).

Deterministic rule precedence, electrical routing constraints, KiCad rule generation, and CLI/MCP usage are documented in [governed routing rules](docs/engineering/routing-rules.md).

Complete KiCad DRC normalization, manufacturing profiles, release policy, categorized findings, evidence gaps, and traceable waivers are documented in [DRC and manufacturing verification](docs/engineering/drc-verification.md).

Read-only routing, power, thermal, EMC, and return-path screening with geometry-linked findings and explicit estimate quality is documented in [PCB signal analysis](docs/engineering/pcb-analysis.md).

Atomic Gerber, drill, documentation, model, BOM, and placement releases with independent validation and deterministic manifests are documented in [manufacturing exports](docs/engineering/manufacturing-exports.md).

Controlled headless renders, normalized model inventory, versioned enclosure inputs, collision evidence, and STEP review are documented in [3D mechanical review](docs/engineering/3d-mechanical-review.md).

Component-linked placement metrics and deterministic approval-gated semantic proposals are documented in [placement review](docs/engineering/placement-review.md).

Versioned MCP tool effects, bounded outputs, progress, project-session manifests, stable resource URIs, and safe binary references are documented in the [governed MCP surface](docs/engineering/mcp-surface-and-resources.md).

Approval-bound file replacement, crash recovery journals, idempotency, and authenticated redacted KiCad IPC are documented in [guarded editing and KiCad IPC](docs/engineering/guarded-editing-and-ipc.md).

End-to-end CLI, MCP, evidence, documentation, reference-design, and release-matrix readiness is validated by `pcb lifecycle readiness fixtures/lifecycle/readiness.v1.yaml` and documented in [lifecycle readiness](docs/engineering/lifecycle-readiness.md).
