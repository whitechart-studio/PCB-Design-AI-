# Production compatibility and quality gates

Production support is defined by [`config/production-compatibility.v1.json`](../../config/production-compatibility.v1.json). A required combination is release-blocking; an informational forward-compatibility combination reports drift without blocking. The current required matrix is Ubuntu, macOS, and Windows on Node.js 20 and 22, plus KiCad 9.0.9 headless ERC, DRC, PDF, SVG, Gerber, and drill execution. Live KiCad IPC is exercised when an authenticated desktop runner is available and otherwise emits an actionable availability diagnostic.

Support removal requires at least 180 days' notice, a migration guide, a tested replacement, and an approved change. At least two Node.js majors and one KiCad major remain supported. Repository rulesets must require `ci`, `production-gates`, and `codeql`; the production release workflow independently reruns the six required OS/Node combinations before entering its protected publishing environment.

## Enforced evidence

`npm run check:production` creates deterministic distribution artifacts and machine-readable reports under `artifacts/quality` and `artifacts/compatibility`. CI retains:

- comprehensive production-code coverage, including untested files selected by globs;
- compatibility results for every required OS/Node pair;
- real KiCad compatibility and approved-fixture drift reports;
- dependency, license, committed-secret, CodeQL, filesystem, package, and container findings;
- measured CLI startup, representative command, MCP, and large-project budgets;
- timeout, cancellation, process crash, partial-write/disk-full, concurrency, output-limit, transaction-recovery, workspace-escape, and log-redaction results.

All critical/high findings are retained for review. Vendor-fixable critical/high findings block automatically; findings without a vendor fix remain visible for exploitability triage. Committed secrets, workspace escape, subprocess injection, transaction data loss, and confirmed critical exploitable vulnerabilities cannot be waived.

## Time-limited exceptions

Exceptions live only in [`config/quality-waivers.v1.json`](../../config/quality-waivers.v1.json). Each entry must contain `id`, `gate`, `owner`, `reason`, `approvedBy`, `issue`, `createdAt`, and `expiresAt`. The maximum duration is 30 days. Expired, incomplete, overlong, or prohibited waivers fail policy validation automatically. A waiver never changes the baseline policy; it records a reviewed temporary exception and its audit trail.

Run the gates locally:

```sh
npm ci --ignore-scripts
npm run check
npm run quality:policy
npm run quality:secrets
npm run quality:audit
npm run package:distribution
npm run test:compatibility
npm run test:quality:performance
npm run test:quality:faults
```

Use `pcb doctor` when a runtime is unsupported. Its structured status and remediation distinguish unavailable, incompatible, and degraded KiCad capabilities instead of silently continuing.

Dependency review is repository-independent: CI compares the pull request lockfile with its exact base commit, rejects newly added or updated production packages with unapproved licenses, and runs the high/critical npm audit policy. It therefore remains enforceable even when GitHub Advanced Security dependency review is unavailable.

CodeQL is also repository-independent: the pinned analyzer scans the complete JavaScript and TypeScript source tree and retains SARIF as a required artifact. When GitHub code scanning is enabled later, the same SARIF can additionally be uploaded to the security dashboard without changing the analysis gate.
