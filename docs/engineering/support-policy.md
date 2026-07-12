# Platform support policy

## Supported baseline

| Surface       | Supported          | Validation                               |
| ------------- | ------------------ | ---------------------------------------- |
| Node.js       | 20 LTS and 22 LTS  | CI build, lint, unit tests               |
| KiCad         | 9.0.x              | Container and golden-fixture conformance |
| Linux amd64   | Tier 1             | CI and release smoke tests               |
| macOS arm64   | Tier 1 development | Docker and native-wrapper smoke tests    |
| Windows amd64 | Planned            | No release guarantee until CI is added   |
| MCP SDK       | Stable 1.x         | Locked dependency and protocol tests     |

Tier 1 means failures block release. Planned platforms may receive fixes but carry no compatibility guarantee.

## Compatibility rules

- KiCad patch releases require the conformance fixture matrix before support is declared.
- New major versions require an ADR and coexistence period; they never silently replace the supported major.
- The Docker image is pinned to an exact KiCad patch and recorded by digest during release.
- Native execution must produce contracts equivalent to the container runtime.
- Dropping a supported runtime requires a major product release and migration notice.
