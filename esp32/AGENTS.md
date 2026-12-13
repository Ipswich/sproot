# esp32/AGENTS.md

PlatformIO firmware for the ESP32 subcontrollers (Arduino framework). The Sproot server talks to it over HTTP. See the root `AGENTS.md` for repository rules.

## Layout

| Path | What it is |
|---|---|
| `lib/sproot_core/` | Plain C++ with no Arduino or hardware includes: parsing, validation, and `WifiController`, which decides when to switch between the Wi-Fi network and the setup hotspot. Built for the ESP32 and for native tests |
| `src/` | Arduino code: `main.cpp` (carries out `WifiController`'s actions), `servers/` (route setup), `handlers/` (HTTP handlers), `sensors/` and `outputs/` (drivers), `otaUpdates/` |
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

`platformio.ini` pins `espressif32@6.13.0`: Arduino core 2.0.17 on ESP-IDF v4.4.7, the same core the deployed images were built with. Newer platform majors switch to Arduino core 3 or 4, which drop headers this code uses (`mbedtls/sha256.h`) and change the image the devices receive over OTA, so moving to one needs testing on a device.

## Partition table

`board_build.partitions = min_spiffs.csv` gives two 1.9 MB app slots; the firmware uses no filesystem. Devices flashed with the older default table keep 1.25 MB app slots until they are re-flashed over USB, so `firmware.bin` must stay at or below `0x140000` bytes for them to update over the air. `scripts/release-firmware.mjs` and the CI build both enforce that limit. The README's "Partition table" section has the details.

## Testing

- Logic goes in `lib/sproot_core/` and gets a native test. Keep it free of `Arduino.h`, `String` and hardware libraries: take `const char *` and plain integers, and return a result the caller turns into an HTTP response.
- Handlers and drivers in `src/` stay thin: read the request, call `sproot_core`, call the hardware, send the response.
- Logic that depends on time or hardware state takes them as arguments (`now`, `stationConnected`) and returns what to do, rather than calling `millis()` or `WiFi` itself. `WifiController` is the example: `loop()` passes in `millis()` and `WiFi.status()` and carries out the returned action, and `test/test_wifi_controller` drives it with a simulated access point to replay scenarios such as a router power cycle.
- A new test suite is a new folder `test/test_<name>/` with a `test_main.cpp` that defines `setUp`, `tearDown` and `main`. Each folder builds as its own program.
- Cover the rejection paths (bad addresses, out-of-range pins, malformed input) as well as the success path.

## CI

`.github/workflows/Firmware.yaml` runs on pushes that touch `esp32/`: the native tests, and a full firmware build.

## Releases

The server serves the firmware committed in `server/static/firmware/esp32/` to the browser flasher and to devices updating over the air; `manifest.json` holds the version and the SHA-256 of `firmware.bin` that devices verify. To publish, bump `VERSION` in `src/Version.h`, run `npm run release:esp32` from the repository root (`scripts/release-firmware.mjs`), and commit `src/Version.h` with the updated files. The script refuses a version that is not higher than the published one, since devices only update to a higher version. The README's "Publishing a firmware release" section has the full steps.
