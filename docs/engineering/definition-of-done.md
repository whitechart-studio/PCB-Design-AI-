# Definition of done

An engineering issue is complete only when all applicable conditions are satisfied.

- Domain terminology, invariants, units, and failure behavior are explicit.
- Serialized inputs and outputs use versioned contracts.
- Application behavior is independent of CLI, MCP, KiCad, and filesystem implementations.
- CLI behavior, JSON output, exit codes, and help text are documented.
- MCP exposure is explicitly approved or rejected based on side effects and payload bounds.
- Unit, integration, conformance, security, and failure-cleanup tests exist as applicable.
- Supported KiCad and platform matrices pass.
- Logs and errors do not expose secrets or uncontrolled environment data.
- Documentation, examples, ADRs, and migration notes are updated.
- The pull request contains validation evidence and no unexplained waiver.
