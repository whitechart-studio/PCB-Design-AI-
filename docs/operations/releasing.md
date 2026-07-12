# Releasing

1. Run `npm ci` and `npm run check` on the oldest supported Node version.
2. Run adapter conformance tests against every supported KiCad major version.
3. Build and smoke-test both binaries.
4. Review dependency audit and generated SBOM.
5. Sign artifacts and publish checksums with release notes.

The KiCad image uses an immutable patch-version tag. Record and review its resolved image digest during each release; production deployment should pin that digest in addition to the tag.

No release may weaken validation thresholds without an explicit ADR.
