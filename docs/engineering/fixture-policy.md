# Fixture and golden-file policy

Every fixture declares identity, purpose, source, license, KiCad version, expected result, checksum policy, and regeneration instructions in `fixture.yaml`.

Golden files are reviewed artifacts, not incidental test output. Regeneration must use a pinned toolchain, produce a semantic diff, and explain intentional changes. Tests write only to isolated temporary directories. Defective fixtures contain one primary fault whenever practical.
