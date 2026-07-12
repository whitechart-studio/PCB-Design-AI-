# Threat model

PCB projects, libraries, archives, paths, KiCad output, MCP arguments, IPC endpoints, and downloaded evidence are untrusted.

Primary threats include path traversal and symlink escape, command injection, unbounded process output, resource exhaustion, malicious archives, parser confusion, artifact overwrite, token disclosure, cross-project data access, unauthorized mutation, dependency compromise, and misleading engineering evidence.

Required controls include canonical workspace boundaries, fixed executable allowlists, shell-free spawning, timeouts and cancellation, output limits, isolated temporary storage, atomic writes, network-disabled KiCad containers, redacted structured logs, explicit mutation authorization, validation and rollback, dependency scanning, SBOM generation, and signed release provenance.

Remote MCP transport remains out of scope until authentication, authorization, tenant isolation, host validation, rate limiting, and audit retention are implemented and reviewed.
