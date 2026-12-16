# esp32/AGENTS.md

PlatformIO firmware for the ESP32 subcontrollers (Arduino framework). The Sproot server talks to it over HTTP. See the root `AGENTS.md` for repository rules.

## Layout

| Path | What it is |
|---|---|
| `lib/sproot_core/` | Plain C++ with no Arduino or hardware includes: parsing and validation, sensor reading JSON, device names, the I2C driver registry, the firmware download check (size, SHA-256, stall timeout), and `WifiController`, which decides when to switch between the Wi-Fi network and the setup hotspot and when to retry mDNS, which the server needs to find the device. Built for the ESP32 and for native tests |
| `src/` | Arduino code: `main.cpp` (carries out `WifiController`'s actions), `servers/` (route setup), `handlers/` (HTTP handlers), `sensors/` and `outputs/` (drivers), `otaUpdates/` (downloads and flashes firmware in a background task; `POST /api/system/update` starts it and returns 202, `GET /api/system/update` reports its progress) |
| `scripts/release-firmware.mjs` | Builds the firmware and publishes it to `server/static/firmware/esp32/` (`npm run release:esp32`) |
| `test/test_<name>/test_main.cpp` | Unity tests, one executable per folder, run on the host |

## Commands

All commands need PlatformIO's `pio` on the `PATH`. The development container has it; for a host install see the README's "The ESP32 firmware" section. The root `package.json` wraps the common ones: `npm run test:esp32`, `npm run build:esp32` and `npm run release:esp32`.

Run these from `esp32/`:

| Task | Command |
|---|---|
| Unit tests (on this machine, no board needed) | `pio test -e native` |
| One test suite | `pio test -e native -f test_i2c_address` |
| Build firmware | `pio run -e esp32doit-devkit-v1` |
| Flash a connected board | `pio run -e esp32doit-devkit-v1 -t upload` |
| Serial output from a connected board | `pio device monitor` |

Run `pio test` with `-e native`. Without it PlatformIO also tries the ESP32 environment, which needs a board connected.

## Platform version

`platformio.ini` pins `espressif32@9.0.0`: Arduino core 4.0.0 on ESP-IDF v6.1.1, with mbedTLS 4, whose low-level hash headers such as `mbedtls/sha256.h` are not public. Hash with the core's `SHA2Builder` (as `otaUpdates.cpp` does) rather than mbedTLS directly. A platform change also changes the bootloader, which over-the-air updates never replace, so a device gets a new bootloader only when it is flashed over USB; test a platform change on a device, including one over-the-air update.

## Partition table

`board_build.partitions = min_spiffs.csv` gives two 1.9 MB app slots; the firmware uses no filesystem. A partition table is only written over USB; over-the-air updates leave it alone.

## Testing

- Logic goes in `lib/sproot_core/` and gets a native test. Keep it free of `Arduino.h`, `String` and hardware libraries: take `const char *` and plain integers, and return a result the caller turns into an HTTP response.
- Handlers and drivers in `src/` stay thin: read the request, call `sproot_core`, call the hardware, send the response.
- Logic that depends on time or hardware state takes them as arguments (`now`, `stationConnected`) and returns what to do, rather than calling `millis()` or `WiFi` itself. `WifiController` is the example: `loop()` passes in `millis()` and `WiFi.status()` and carries out the returned action, and `test/test_wifi_controller` drives it with a simulated access point to replay scenarios such as a router power cycle.
- A new test suite is a new folder `test/test_<name>/` with a `test_main.cpp` that defines `setUp`, `tearDown` and `main`. Each folder builds as its own program.
- Cover the rejection paths (bad addresses, out-of-range pins, malformed input) as well as the success path.
- The protocol messages and Noise test vectors shared with the server are in `common/fixtures/esp32/`. Native tests find that folder through the `SPROOT_PROTOCOL_FIXTURES_DIR` define.

## CI

`.github/workflows/Firmware.yaml` runs on every push: the native tests, and a full firmware build.

## Releases

The server serves the firmware committed in `server/static/firmware/esp32/` to the browser flasher and to devices updating over the air; `manifest.json` holds the version and the SHA-256 of `firmware.bin` that devices verify. To publish, bump `VERSION` in `src/Version.h`, run `npm run release:esp32` from the repository root (`scripts/release-firmware.mjs`), and commit `src/Version.h` with the updated files. The script refuses a version that is not higher than the published one, since devices only update to a higher version. The README's "Publishing a firmware release" section has the full steps.
