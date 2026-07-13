# Security Hardening

The security gate validates the reviewed threat model:

```sh
pcb security harden fixtures/security/threat-model.v1.yaml
```

The MCP equivalent is `validate_security_hardening`.

The gate keeps remote MCP disabled until authentication controls exist, requires IPC token output to be fingerprint-only, checks browser KiCad GUI access is local-only by default, verifies container evidence paths, requires no-new-privileges in reviewed container manifests, and ensures release evidence includes checksums, SBOM, provenance, and signed artifacts through the distribution release plan.

Browser KiCad is local-only:

```sh
docker compose -f infra/docker/compose.yaml up --build kicad-gui
```

Open `http://127.0.0.1:6080`. Remote/LAN exposure requires an explicit authenticated network layer; the compose service must not be published directly.
