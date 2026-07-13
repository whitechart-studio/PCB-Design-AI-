# Installing distributions

## CLI and MCP server

Node.js 20.12 or newer is required. Install both public packages globally:

```sh
npm install --global @whitechart-studio/pcb-cli@0.1.0 @whitechart-studio/pcb-mcp-server@0.1.0
pcb --version
pcb doctor
pcb-mcp
```

The executables are self-contained bundles and do not require a repository checkout, workspace package, or development dependency. Live KiCad IPC additionally requires the matching `pcb-kicad-ipc-bridge` archive from the GitHub Release and KiCad's authenticated API environment.

Upgrade or deliberately roll back by pinning both packages to the same version:

```sh
npm install --global @whitechart-studio/pcb-cli@0.2.0 @whitechart-studio/pcb-mcp-server@0.2.0
npm install --global @whitechart-studio/pcb-cli@0.1.0 @whitechart-studio/pcb-mcp-server@0.1.0
```

Uninstall with:

```sh
npm uninstall --global @whitechart-studio/pcb-cli @whitechart-studio/pcb-mcp-server
```

## Deterministic KiCad container

Use an immutable version tag and, in production, the digest recorded in the release manifest:

```sh
docker pull ghcr.io/whitechart-studio/pcb-kicad-cli:v0.1.0
docker run --rm --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --user 65532:65532 \
  --tmpfs /tmp:rw,noexec,nosuid,size=64m \
  ghcr.io/whitechart-studio/pcb-kicad-cli:v0.1.0 version
```

For project operations, mount only the intended workspace and provide a writable temporary filesystem when KiCad needs it. Do not add host networking or capabilities to work around a failed command; use `pcb doctor` and review the capability report first.
