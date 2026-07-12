# External process execution

All vendor tools, including `kicad-cli`, run through the shared safe process runner. Callers provide an executable and an argument array; commands are never assembled into a shell string and `shell` is always disabled.

## Runtime limits

The default timeout is 30 seconds. Standard output and standard error are limited independently to 1 MiB. A caller may lower or raise these limits for a documented operation, but every value must be a positive safe integer. Cancellation uses `AbortSignal`.

On timeout, cancellation, or output overflow, the child receives `SIGTERM` and the operation rejects with a stable typed error. The runner never returns partial output as a successful result. Normal non-zero exits remain structured process results so an adapter can translate vendor-specific diagnostics without losing the exit code.

## Environment policy

Callers must use a fixed or explicitly configured executable, pass untrusted values only as argument elements, provide a workspace-authorized working directory, and avoid forwarding uncontrolled environment data. Secrets and complete environment dumps must never appear in errors or protocol responses.

The runner distinguishes start failure, timeout, cancellation, output overflow, non-zero exit, signal termination, and success. Tests cover every classification and both bounded output streams.
