# Deterministic 3D and mechanical review

The 3D review boundary combines versioned enclosure inputs, normalized KiCad model references, deterministic component envelopes, controlled headless renders, and STEP export. Profiles declare enclosure interior, wall clearance, keepout and cable-access volumes, mounting holes, component body dimensions, model policy, image resolution, quality, appearance preset, and exact camera settings.

Component bodies are rotated in the board plane and reduced to deterministic axis-aligned bounding boxes. Top-side Z begins at the declared board thickness; bottom-side bodies extend below Z=0. Reports identify body-to-body collisions, enclosure clearance, keepout intrusion, connector access, mounting-hole mismatch, and missing model references with explicit millimetre measurements and assumptions. These envelope checks screen fit risk but do not claim exact boundary-representation collision analysis.

KiCad 9 renders top, bottom, isometric, and detail PNGs headlessly. Volatile PNG metadata is removed without altering pixels, and STEP timestamps are canonicalized before hashing. PNG signatures and governed viewport bounds plus STEP physical-file markers are validated before atomic publication. A failed render or export leaves the prior artifact set intact. The artifact manifest records the complete mechanical profile, source hash, KiCad version, camera/theme settings, exact published dimensions, file hashes, and a deterministic manifest hash.

Evidence profiles use KiCad's basic orthographic renderer because the high-quality ray tracer and perspective projection use stochastic sampling in the pinned runtime. Those presentation modes are rejected here so identical inputs produce byte-identical signed artifacts.

The pinned KiCad 9.0.7 Linux viewport accepts governed requests up to 1280 x 1024 pixels. KiCad removes a small platform viewport frame from the PNG; the validator bounds that difference and records the exact published width and height in every render artifact rather than clamping or upscaling pixels silently.

```sh
pcb mechanical review board.kicad_pcb \
  --profile mechanical-review-profile.yaml \
  --output artifacts/3d-review
```

The constrained MCP equivalent is `review_board_mechanics_3d`; writes remain limited to configured artifact roots.
