# ADR 0001: KiCad is the automation foundation

Status: accepted

KiCad provides open project formats, a maintained CLI, a stable-direction IPC API, broad platform support, and an established engineering community. The platform wraps KiCad rather than forking it. Vendor-specific behavior remains behind `PcbAutomationPort`, protecting CLI and MCP contracts from KiCad version changes.
