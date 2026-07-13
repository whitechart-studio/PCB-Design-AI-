# Releasing

1. Run `npm ci` and `npm run check` on the oldest supported Node version.
2. Run adapter conformance tests against every supported KiCad major version.
3. Build and smoke-test both binaries.
4. Review dependency audit and generated SBOM.
5. Sign artifacts and publish checksums with release notes.

The KiCad image uses an immutable patch-version tag. Record and review its resolved image digest during each release; production deployment should pin that digest in addition to the tag.

Rollback: keep the previous CLI package, MCP package, checksums, SBOM, provenance, and container digest available until the new release is verified by a fresh-machine smoke test. If verification fails, republish the previous package metadata, restore the previous container digest, and record the rollback reason in release notes before attempting another release.

Release automation runs with read-only verification permissions until publish credentials are isolated in a dedicated release environment. Pull-request CI must remain `contents: read`; publishing requires a separate approval gate and short-lived credentials.

No release may weaken validation thresholds without an explicit ADR.
