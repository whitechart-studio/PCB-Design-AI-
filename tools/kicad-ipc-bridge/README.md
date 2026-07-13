# KiCad IPC bridge

This package is the authenticated process boundary between the TypeScript platform and KiCad's official `kicad-python` bindings. Install it into a dedicated Python 3.11+ environment:

```sh
python3 -m pip install ./tools/kicad-ipc-bridge
```

The `pcb-kicad-ipc-bridge` executable accepts one JSON request on stdin and emits one JSON envelope on stdout. Authentication is read only from `KICAD_API_SOCKET` and `KICAD_API_TOKEN`; credentials are never accepted in arguments or response data.

KiCad 9 and 10 expose IPC through a running GUI PCB Editor. This bridge therefore supports live board queries and atomic guarded board-property transactions on those releases. Unsupported schematic mutations and unsupported edit types fail closed. KiCad 9 headless DRC and manufacturing exports use the separate `kicad-cli` E2E path.
