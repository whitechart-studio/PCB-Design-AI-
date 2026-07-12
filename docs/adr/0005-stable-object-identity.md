# ADR 0005: Separate identity from file position

Status: accepted

Engineering objects use stable logical identifiers when available and deterministic composite identities otherwise. File offsets, formatting order, and generated references are provenance, not primary identity. Matching decisions in semantic diffs must be explainable.
