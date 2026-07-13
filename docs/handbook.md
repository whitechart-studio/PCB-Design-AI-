# PCB Engineering Handbook

This handbook is the entry point for the deterministic PCB engineering platform. The platform exposes one application core through the `pcb` CLI and the `pcb-mcp` server. KiCad remains the design authority for files, ERC/DRC, exports, and optional human review, while agents use structured contracts and audited command results.

## Install and Verify

```sh
npm install
npm run docker:kicad:build
npm run docker:kicad:doctor
npm run check
npm run build
```

Native KiCad is supported when `kicad-cli` is on `PATH`, or by setting `KICAD_CLI`:

```sh
KICAD_CLI=/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli node apps/cli/dist/main.js doctor
```

For the pinned container runtime:

```sh
KICAD_CLI=./tools/development/kicad-cli-docker node apps/cli/dist/main.js doctor
```

## Lifecycle Map

1. Requirements and policy: validate normalized requirements and resolve organization/fabricator profiles.
2. Architecture: generate typed system blocks, ports, power domains, and schematic approval gates.
3. Knowledge and bundles: ingest governed sources, install vendor/library bundles, record decisions, and lock versions.
4. Components and libraries: validate symbols, footprints, 3D models, approved records, alternates, and production eligibility.
5. Schematic: inspect existing KiCad schematics or draft deterministic `SchematicIntent`, write KiCad files, and validate generated output.
6. Board: inspect geometry, stack-up, mechanical constraints, routing rules, placement, return paths, EMC, thermal, and power assumptions.
7. Verification: run ERC, engineering ERC, DRC, manufacturing DRC, quality gates, and performance budgets.
8. Editing: preview guarded edits, require approval, apply through IPC or file transaction boundaries, validate, audit, and roll back on failure.
9. Manufacturing and release: export manufacturing packages, execute jobsets, build release bundles, run security hardening, and validate distribution plans.
10. Human review: use local-only browser KiCad at `http://127.0.0.1:6080` when visual review is needed.

## Reference Workflow

A new engineer can validate the reference workflow without manual file surgery:

```sh
pcb quality reference-design examples/reference-design/reference-workflow.v1.yaml
pcb quality fixture-matrix fixtures/quality/kicad-compatibility-matrix.v1.yaml
pcb quality performance-budgets fixtures/quality/performance-budgets.v1.yaml
pcb security harden fixtures/security/threat-model.v1.yaml
pcb ops release-plan fixtures/distribution/release-plan.v1.yaml
```

The reference manifest starts from `fixtures/requirements/reference-specification.v1.yaml`, names each lifecycle command, points to evidence, and publishes a final package manifest plus traceability report.

## Agent-First Schematic Creation

Agents should build schematics through knowledge bundles and `SchematicIntent`, not GUI automation:

```sh
pcb bundle install fixtures/bundles/ti-power-demo.v2.yaml
pcb bundle inspect bundle:ti-power-demo
pcb kb inspect-intelligence Regulator:TPS62933
pcb schematic draft --pattern buck-regulator --target Regulator:TPS62933 --vin 24V --vout 5V --iout 2A
pcb schematic intent validate fixtures/schematic-intent/valid.v1.yaml
pcb schematic preview-kicad fixtures/schematic-intent/valid.v1.yaml
pcb schematic write-kicad fixtures/schematic-intent/valid.v1.yaml --out artifacts/generated
pcb schematic validate-generated fixtures/schematic-intent/valid.v1.yaml artifacts/generated/main.kicad_sch --artifacts artifacts/review
```

Designs lock bundle versions and source fingerprints with:

```sh
pcb bundle lock
```

Human review is optional and local-only:

```sh
docker compose -f infra/docker/compose.yaml up --build kicad-gui
```

## MCP Configuration

Run the MCP server over stdio:

```sh
node apps/mcp-server/dist/main.js
```

Inspect the governed surface:

```sh
pcb mcp surface
```

Remote MCP transport is disabled until authentication controls exist. Tool effects are explicitly labeled as read-only, workspace-write, or session-state. Binary outputs are exposed through resource references rather than raw payloads.

## Safety Rules

- Inputs and outputs use versioned contracts from `packages/contracts`.
- External processes use argument arrays, never shell strings.
- Workspace boundaries authorize every read/write path.
- Mutating flows must preview before approval and validate after apply.
- IPC tokens, environment secrets, and local paths are redacted or fingerprinted.
- Release bundles require checksums, SBOM, provenance, signatures, and rollback documentation.

## Troubleshooting

Use structured diagnostics before dumping raw environment data:

```sh
pcb ops diagnostics --correlation-id local-debug --env HOME,PATH,KICAD_CLI,NPM_TOKEN
```

Common checks:

- KiCad unavailable: run `pcb doctor`, then verify `KICAD_CLI` or `npm run docker:kicad:doctor`.
- Workspace violation: run `pcb workspace check <path> --access read` or `--access write`.
- MCP output too large: expose the artifact through a project-session resource instead of a tool result.
- Browser KiCad unreachable: confirm `docker compose -f infra/docker/compose.yaml config` shows `host_ip: 127.0.0.1` and open `http://127.0.0.1:6080`.
- Release blocked: run `pcb security harden`, `pcb ops release-plan`, and the quality gates to identify missing evidence.

## Contribution

Before opening a PR:

```sh
npm run crg:check
npm run check
npm run build
```

Keep changes scoped to the lifecycle boundary being modified. Add or update contracts for public inputs/outputs, keep CLI and MCP behavior on the same core service, add focused tests for new failure modes, update docs with runnable examples, and avoid weakening validation gates without an ADR.

## Primary References

- Architecture: `docs/architecture/overview.md`
- CLI command examples: `docs/engineering/command-examples.md`
- Agent schematic developer: `docs/engineering/agent-schematic-cli.md`
- MCP surface and resources: `docs/engineering/mcp-surface-and-resources.md`
- Guarded editing and IPC: `docs/engineering/guarded-editing-and-ipc.md`
- Manufacturing exports: `docs/engineering/manufacturing-exports.md`
- Security hardening: `docs/engineering/security-hardening.md`
- Operations and distribution: `docs/operations/diagnostics-and-distribution.md`
- Support policy: `docs/engineering/support-policy.md`
- Definition of done: `docs/engineering/definition-of-done.md`
