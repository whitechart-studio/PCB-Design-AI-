# Schematic Examples

`esp32-s3-usb-ti-power.v1.yaml` is a first agent-authored schematic intent for
the no-GUI flow. It models a compact ESP32-S3 design with USB-C power/data, a
TI-style 3.3V regulator block, reset and boot buttons, a user LED, I2C pullups,
and a Qwiic-style I2C header.

Generate the KiCad schematic from the workspace root:

```sh
npm run dev:cli -- schematic write-kicad examples/schematic/esp32-s3-usb-ti-power.v1.yaml --out artifacts/examples/esp32-s3-usb-ti-power
```

The generated root sheet is:

```text
artifacts/examples/esp32-s3-usb-ti-power/esp32_s3_usb_ti_power.kicad_sch
```

This is an engineering example, not a production-release schematic. Before
hardware use, map every ESP32-S3 module pin against the exact module variant,
replace placeholder asset fingerprints with approved library records, verify
USB-C ESD/protection needs, and run ERC with the selected KiCad libraries.

`ti-half-bridge-dual-channel.v1.yaml` is the professional visual benchmark. It models two aligned
gate-driver, bootstrap, MOSFET half-bridge, and output-filter channels with an A4 engineering title
block, real KiCad library identifiers, footprints, MPN evidence, and a warning approval gate.

```sh
npm run dev:cli -- schematic compile examples/schematic/ti-half-bridge-dual-channel.v1.yaml \
  --out artifacts/examples/ti-half-bridge \
  --artifacts artifacts/examples/ti-half-bridge-review
```

The fixture is reference-grade and intentionally not production-certified. A qualified engineer
must select the exact driver topology, gate resistors, dead-time/control method, protection,
clearance, thermal design, and component ratings before hardware use.
