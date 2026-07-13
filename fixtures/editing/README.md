# Guarded editing fixture

- Source: created for this repository; no external design data.
- License: Apache-2.0, matching the repository.
- KiCad version: format-independent JSON transaction fixture.
- Purpose: deterministic preview, approval, validation, replay, and rollback checks.
- Expected result: preview reports the documented current-file hash and a stable plan hash; applying in a workspace that authorizes `fixtures/editing` replaces revision 1 with revision 2 and commits the journal.
