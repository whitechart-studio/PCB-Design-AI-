# Hierarchical system architecture planning

The architecture planner converts a validated design specification into a deterministic system plan before schematic capture begins. It does not select components or write KiCad files; those are later, separately governed stages.

## Generated structure

Every plan contains a top-level system block, one power block and domain for each supply rail, and one interface block and connection for each declared interface. Blocks define purpose, parent hierarchy, typed input/output ports, and requirement-linked constraints. Stable identities derive from specification object identities rather than array positions.

The planner inventories traceable requirements for rails, interfaces, environmental limits, and compliance standards. Automatic mode assigns rail requirements to power blocks, interface requirements to interface blocks, and global constraints to the system block.

```bash
pcb architecture plan fixtures/requirements/reference-specification.v1.yaml
```

## Explicit engineering intent

An optional JSON or YAML intent document can add functional blocks, ports, hierarchy, and manual allocations. Set `allocationMode: explicit` when an engineer must approve every mapping.

```bash
pcb architecture plan fixtures/requirements/reference-specification.v1.yaml \
  --intent fixtures/requirements/explicit-architecture-intent.v1.yaml
```

In explicit mode, every requirement without an allocation is returned as `UNRESOLVED_ALLOCATION`. The plan status becomes `blocked`, `schematicApproval.allowed` is false, and the CLI exits with engineering-validation code 5. Unknown blocks, unknown requirements, duplicate identities, missing parents, and hierarchy cycles are invalid requests.

## Trust boundary

Specifications and intent files are read through the canonical workspace boundary. The MCP `generate_system_plan` tool is read-only and returns the same contract as the CLI. Neither interface mutates a specification, approves a blocked plan, or creates a schematic.
