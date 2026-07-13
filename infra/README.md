# Infrastructure

Container definitions and deployment assets. Runtime images are pinned, hardened, reproducible, and isolated from product-domain code.

## Browser KiCad

Start the local browser-accessible KiCad desktop:

```sh
docker compose -f infra/docker/compose.yaml up --build kicad-gui
```

Open `http://127.0.0.1:6080` and use the desktop session to launch KiCad. The repository is mounted at `/workspace`, so committed fixtures and local designs can be opened from that path.

The noVNC port is bound to `127.0.0.1` by default. Remote or LAN access requires explicit additional authentication and network configuration; do not publish this service directly.
