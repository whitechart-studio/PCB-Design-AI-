# Engineering knowledge and provenance

The governed knowledge store preserves the evidence behind PCB engineering decisions. It is workspace-local, content-addressed, versioned, and suitable for deterministic CLI automation.

## Storage model

`PCB_KNOWLEDGE_ROOT` selects the store and defaults to `.pcb/knowledge`. Source bytes are copied into `objects/<sha256>` and catalog metadata is written atomically to `catalog.json`. Re-ingesting identical content with identical metadata returns the existing source identity. The catalog is sorted by stable identity so export and revision comparison do not depend on ingestion order.

Every source records its kind, title, source version, SHA-256 checksum, byte length, media type, original filename, license, access classification, lifecycle, content path, and ingestion timestamp. Lifecycle values are `draft`, `approved`, `deprecated`, and `revoked`; the current slice records lifecycle but does not yet implement promotion authorization, which belongs to the library-governance workflow.

## Evidence rules

A supported engineering claim must cite at least one ingested source and include a locator such as a page, section, table, or paragraph. Unsupported claims are explicitly marked `unsupported`. Claims also preserve assumptions, confidence, and affected object identities.

Decisions preserve recommendation, rationale, claims, author, affected objects, and timestamp. A decision referencing a source absent from the catalog is rejected. Stable source and decision identities survive catalog export and enable later semantic revision comparison.

## CLI

```bash
pcb knowledge ingest ./regulator.pdf \
  --kind datasheet \
  --title "Regulator datasheet" \
  --source-version "Rev A" \
  --license vendor-publication \
  --access public \
  --lifecycle approved

pcb knowledge list
pcb knowledge record-decision --input '{"schemaVersion":"1.0", ...}'
```

The CLI is the mutation surface. MCP exposes only `list_engineering_knowledge`; models cannot ingest content or write decisions through the initial MCP surface.

## Security and recovery

Source reads and store writes pass through canonical workspace authorization. Traversal and symlink escape are rejected. Objects are immutable by checksum, and the catalog uses a write-then-rename transaction so a failed write does not publish a partial manifest. Back up or version `.pcb/knowledge/catalog.json` together with its referenced objects.
