# ADR 0003: Use explicit units and coordinate frames

Status: accepted

Domain APIs never expose ambiguous numeric dimensions. Length, angle, voltage, current, temperature, tolerance, and impedance carry explicit units. Serialized contracts use named unit fields. Coordinate values declare origin, axes, side, and transformation provenance.
