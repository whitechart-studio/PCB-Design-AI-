# Production releases

Releases are built once from an immutable `vMAJOR.MINOR.PATCH` tag. The root package version, CLI version, MCP version, Python bridge archive, container tag, release manifest, and Git tag must be identical. Prereleases are exercised through the release-candidate workflow but are not published by the production workflow.

## One-time repository controls

1. Protect the `production-release` GitHub environment with required reviewers and prevent self-review.
2. Add an immutable-tag ruleset targeting `v*`; restrict tag creation to release maintainers and disallow updates and deletions.
3. Configure npm trusted publishers for `@whitechart-studio/pcb-cli` and `@whitechart-studio/pcb-mcp-server` with repository `whitechart-studio/PCB-Design-AI-`, workflow `release.yml`, and environment `production-release`.
4. Keep package visibility public. Trusted publishing requires npm CLI 11.5.1 or newer and uses GitHub OIDC; do not create an `NPM_TOKEN` secret.
5. Protect `main` with the mandatory CI and release-candidate checks.

Also require the `production-gates` compatibility/security jobs and `codeql`. Their policy and exception process are documented in [Production compatibility and quality gates](production-gates.md).

The first publication of a new npm package may require a maintainer to bootstrap the package once before its trusted publisher can be configured. That exception must use a short-lived granular token, be recorded in the release notes, and be revoked immediately.

## Candidate and production flow

Run **release-candidate** manually with a SemVer candidate, or let it run on a packaging pull request. It performs the full quality gate, creates deterministic package/SBOM/checksum/provenance artifacts, installs the tarballs on Linux, macOS, and Windows with Node 20 and 22, verifies upgrade/downgrade/uninstall, and runs the KiCad image as a non-root process with no network, capabilities, privilege escalation, or writable root filesystem. It never receives publish permissions.

For production:

1. Update `package.json` and the lockfile to the stable release version and merge through CI.
2. Create the protected tag `vMAJOR.MINOR.PATCH` at the reviewed commit.
3. A required reviewer approves the `production-release` environment.
4. The workflow rebuilds and verifies all artifacts, creates GitHub artifact attestations, publishes both npm packages through OIDC, pushes the versioned GHCR image, attests its digest, and creates the GitHub Release with generated changelog notes.
5. A clean runner installs from npm and exercises CLI version, doctor, MCP initialize, and tool listing.

Action dependencies are pinned to full commit SHAs. Job permissions default to `contents: read`; only the protected publishing job receives short-lived write and OIDC permissions.

## Verification

Download the release assets and verify the local evidence before deployment:

```sh
sha256sum --check checksums.sha256
gh attestation verify whitechart-studio-pcb-cli-0.1.0.tgz --repo whitechart-studio/PCB-Design-AI-
gh attestation verify oci://ghcr.io/whitechart-studio/pcb-kicad-cli:v0.1.0 --repo whitechart-studio/PCB-Design-AI-
npm view @whitechart-studio/pcb-cli@0.1.0 dist.integrity
docker inspect ghcr.io/whitechart-studio/pcb-kicad-cli:v0.1.0 --format '{{index .RepoDigests 0}}'
```

Retain the candidate workflow URL, production workflow URL, clean-install matrix, `release-manifest.json`, SBOM, checksums, provenance, attestations, and resolved container digest as the release evidence set.

## Rollback, revocation, and recovery

Never overwrite an npm version, Git tag, GitHub Release asset, or container version tag.

- Application rollback: pin consumers to the previous known-good npm versions and container digest. The automated lifecycle test verifies install, upgrade, downgrade, and uninstall behavior for every candidate.
- Bad npm release: immediately deprecate it with a reason and replacement version. Unpublish only when npm policy permits and legal/security review requires it.
- Bad container: remove the mutable `latest` reference, deploy the previous recorded digest, and leave the bad immutable version identified in the incident record.
- Compromised artifact: delete mutable distribution pointers, deprecate affected npm versions, revoke affected credentials or trust relationships, publish a security advisory, and issue a new version. Do not reuse the compromised version.
- Partial publication: stop the workflow, record exactly which channels succeeded, do not retry already-published versions, and publish a new patch version after correcting the fault. GitHub Release creation is last so an incomplete release is not advertised as complete.

Quarterly, perform a rollback drill in a clean environment: install the current and previous releases, downgrade both packages, deploy the previous container digest, verify CLI/MCP health, then restore the current release. Record date, operators, versions/digests, commands, results, recovery time, and follow-up issues. No release may weaken validation thresholds without an explicit ADR.
