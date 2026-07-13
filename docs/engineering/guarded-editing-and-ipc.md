# Guarded Editing and KiCad IPC

## Semantic guarded edits

Guarded editing separates preview from mutation. A request can be previewed without approval:

```sh
pcb edit preview fixtures/editing/guarded-edit-preview.v1.yaml
```

Applying requires `approval.approved: true` in the request:

```sh
pcb edit apply fixtures/editing/guarded-edit-approved.v1.yaml
```

The coordinator discovers a KiCad IPC instance, requires explicit `ipc.instanceId` when multiple instances are available, negotiates protocol/version support, snapshots the target, applies typed operations, validates, and rolls back from the snapshot when validation fails. Repeated applies with the same `idempotencyKey` replay the recorded result in-process.

IPC discovery never emits raw authentication tokens. Tokens are represented only as SHA-256 fingerprints:

```sh
pcb edit ipc-discover --instance-id kicad-reference --token "$KICAD_IPC_TOKEN"
```

The MCP tools are `discover_kicad_ipc_instances`, `preview_guarded_edit`, and `apply_guarded_edit`. Discovery and preview are read-only. Apply is a workspace-write tool and remains behind the core `KicadIpcPort`.

## Durable file transactions

## Purpose

The editing boundary separates deterministic planning from workspace mutation. A caller previews a transaction, reviews the exact file hashes and paths, then supplies the returned `planHash` with an approver identity. Apply repeats the inspection before writing, so a changed target or proposal invalidates the approval.

## Transaction lifecycle

1. `pcb transaction preview <specification>` validates the specification and hashes the target and proposal without writing.
2. A reviewer approves the exact `planHash`.
3. `pcb transaction apply <specification> --approve <planHash> --approved-by <actor>` rechecks both hashes, snapshots the target, writes an atomic recovery journal, replaces the target, and validates the result.
4. Successful validation commits the journal. Failed validation restores the byte-exact snapshot and records a rollback.
5. Repeating the same committed transaction returns an idempotent replay. Reusing its identity for another plan is rejected.
6. `pcb transaction recover <transactionId>` restores an interrupted `prepared` or `applied` transaction.

Only the configured `PCB_EDIT_ROOT` is editable. Recovery data is confined to `.pcb/transactions`. Journal content is schema-validated before it can select a recovery target. Atomic per-target lock files prevent concurrent editors; recovery clears a lock only when its recorded local process is no longer alive.

## KiCad IPC boundary

KiCad's IPC API uses Protocol Buffers over an NNG socket. The adapter discovers `KICAD_API_SOCKET` and `KICAD_API_TOKEN`, creates stable hashed instance identifiers, and never returns the socket path or token. With multiple instances, callers must choose an explicit identifier.

The transport delegates to a trusted `pcb-kicad-ipc-bridge` helper (overridable with `KICAD_IPC_HELPER`). The helper receives only the typed operation as a process argument; the socket and token are passed in the child environment. Stdout, stderr, timeout, retries, API version, and KiCad version are bounded or validated. Current operations are read-only: `get-version` and `get-open-documents`.

KiCad 9 and 10 process IPC requests on the GUI thread, so the adapter treats busy responses as bounded retries. Headless IPC is rejected before KiCad 11.

## Agent surfaces

Semantic edit commands remain under `pcb edit`; durable file transactions use `pcb transaction`; authenticated read-only IPC queries use `pcb ipc`. MCP publishes both surfaces with explicit read-only or workspace-write effects. Apply and recovery report progress and never claim external-world access.

## Operational checks

- Keep the bridge executable controlled by the installation, not the workspace.
- Never log inherited IPC environment variables.
- Use a unique transaction ID and idempotency key for each engineering intent.
- Preserve `.pcb/transactions` until the design revision is released and audited.
- Test crash recovery and validation rollback before enabling a new editable file type.

## References

- [KiCad IPC API overview](https://dev-docs.kicad.org/en/apis-and-binding/ipc-api/)
- [KiCad IPC API for add-on developers](https://dev-docs.kicad.org/en/apis-and-binding/ipc-api/for-addon-developers/index.html)
