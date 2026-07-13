# Guarded Editing and KiCad IPC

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
