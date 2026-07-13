# Knowledge bundles

Knowledge bundles are versioned engineering libraries. They extend ordinary EDA libraries with
source provenance, trust state, component summaries, patterns, rules, and reproducible lockfiles.

## Trust States

- `imported`: copied from an external source, not yet interpreted.
- `parsed`: structurally parsed by the platform.
- `reviewed`: checked by engineering review for intended use.
- `production-approved`: eligible for build-ready generation.
- `deprecated`: retained for reproducibility, not preferred for new work.
- `revoked`: blocked for future build-ready generation.

Agents may search broad imported knowledge, but build-ready schematic generation must respect trust
state and project policy.

## CLI

```bash
pcb bundle install fixtures/bundles/ti-power-demo.v1.yaml
pcb bundle list
pcb bundle inspect bundle:ti-power-demo
pcb bundle lock
```

The lockfile pins installed bundle IDs, versions, trust states, domains, and manifest hashes. Future
bundle update/diff work should never mutate a project's lockfile silently.
