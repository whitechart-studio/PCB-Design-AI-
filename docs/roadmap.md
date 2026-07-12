# Roadmap

All phases use the repository-wide [definition of done](engineering/definition-of-done.md) and [support policy](engineering/support-policy.md).

## Phase 1 — trustworthy inspection

- Environment doctor and KiCad capability discovery
- Project, schematic, and board summaries
- Complete KiCad JSON report parsing for ERC and DRC
- Golden fixtures across supported KiCad versions

## Phase 2 — manufacturing automation

- Gerber, drill, position, BOM, PDF, SVG, and STEP exports
- Reproducible job-set execution
- Manifest, hashes, archive, and release gate

## Phase 3 — engineering intelligence

- Net, footprint, layer, stack-up, and constraint queries
- Semantic revision comparison
- Organization policy profiles and CI annotations

## Phase 4 — guarded editing

- KiCad IPC adapter
- Transactional, narrowly scoped edits
- Preview/approve/apply/validate/rollback workflow
- Full audit trail and idempotency keys
