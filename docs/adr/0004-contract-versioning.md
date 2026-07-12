# ADR 0004: Version serialized contracts

Status: accepted

Public contracts use explicit schema versions. Additive optional fields are backward compatible; removed or reinterpreted fields require a new major contract version and migration notes. Internal domain models do not double as serialized contracts.
