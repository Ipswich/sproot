# esp32/AGENTS.md

PlatformIO firmware for the ESP32 subcontrollers (Arduino framework). The Sproot server talks to it over one encrypted WebSocket at `ws://<device>/api/ws`: `Noise_NNpsk0_25519_AESGCM_SHA256` with a 32-byte key per device, set over USB serial, and JSON messages inside the Noise frames. The protocol is defined in `common/src/esp32/Protocol.ts`. See the root `AGENTS.md` for repository rules.

## Layout

| Path | What it is |
|---|---|
| `lib/sproot_core/` | Plain C++ with no Arduino or hardware includes: the Noise handshake and cipher state (`Noise`, with the crypto passed in), the device's side of a session (`DeviceSession`), request parsing and dispatch and reading results (`DeviceProtocol`), the serial command parser and provisioning checks (`SerialCommand`), the sensor reading cache (`SensorCache`), which connections get a slot (`SessionAdmission`), device names, the I2C driver registry, base64 decoding, the firmware upload check (`FirmwareUpload`: chunk order, the size and SHA-256 from `updateBegin`, one update per session, the stall timeout), and `WifiController`, which decides when to switch between the Wi-Fi network and the setup hotspot and when to retry mDNS, which the server needs to find the device. Built for the ESP32 and for native tests |
| `src/` | Arduino code: `main.cpp` (carries out `WifiController`'s actions and runs the serial commands), `servers/` (`DeviceSocket` serves `/api/ws` in normal mode; `SoftAP` is the setup hotspot's captive portal), `crypto/` (`PsaCrypto`, Noise's crypto on mbedTLS 4's PSA API), `device/` (the Wi-Fi network, device key, hotspot password and output failsafe values in NVS), `serial/` (`identify`, `provision` and `reset` over USB serial), `sensors/` (drivers, and the task that reads the sensors Sproot asks for in the background) and `outputs/` (drivers), `otaUpdates/` (the task that carries out `updateBegin`, `updateChunk` and `updateEnd` off the WebSocket task: writes each chunk to the other app partition, checks the size and SHA-256 at the end, replies, then restarts) |
| `scripts/release-firmware.mjs` | Builds the firmware and publishes it to `server/static/firmware/esp32/` (`npm run release:esp32`) |
| `test/test_<name>/test_main.cpp` | Unity tests, one executable per folder, run on the host |

## Commands

All commands need PlatformIO's `pio` on the `PATH`. The development container has it; for a host install see the README's "The ESP32 firmware" section. The root `package.json` wraps the common ones: `npm run test:esp32`, `npm run build:esp32` and `npm run release:esp32`.

Run these from `esp32/`:

| Task | Command |
|---|---|
| Unit tests (on this machine, no board needed) | `pio test -e native` |
| One test suite | `pio test -e native -f test_i2c_address` |
| Unit test coverage of `lib/sproot_core/` (needs `pip install gcovr`) | `npm run coverage:esp32` from the repository root |
| Build firmware | `pio run -e esp32doit-devkit-v1` |
| Flash a connected board | `pio run -e esp32doit-devkit-v1 -t upload` |
| Serial output from a connected board | `pio device monitor` |

Run `pio test` with `-e native`. Without it PlatformIO also tries the ESP32 environment, which needs a board connected.

## Platform version

`platformio.ini` pins `espressif32@9.0.0`: Arduino core 4.0.0 on ESP-IDF v6.1.1, with mbedTLS 4, whose low-level hash headers such as `mbedtls/sha256.h` are not public. Hash with the core's `SHA2Builder` (as `otaUpdates.cpp` does) rather than mbedTLS directly. A platform change also changes the bootloader, which over-the-air updates never replace, so a device gets a new bootloader only when it is flashed over USB; test a platform change on a device, including one over-the-air update.

## Partition table

`board_build.partitions = min_spiffs.csv` gives two 1.9 MB app slots; the firmware uses no filesystem. A partition table is only written over USB; over-the-air updates leave it alone.

## Testing

- Logic goes in `lib/sproot_core/` and gets a native test. Keep it free of `Arduino.h`, `String` and hardware libraries: take `const char *` and plain integers, and return a result the caller sends. ArduinoJson is allowed; it is plain C++.
- Code in `src/` stays thin: read the message, call `sproot_core`, call the hardware, send the reply.
- The native environment links OpenSSL (`-lcrypto`): `test/support/OpenSslCrypto.h` is the host crypto for the Noise tests, and `test/support/Fixtures.h` reads the shared fixtures. GitHub's `ubuntu-latest` has `libssl-dev`; elsewhere install it.
- Logic that depends on time or hardware state takes them as arguments (`now`, `stationConnected`) and returns what to do, rather than calling `millis()` or `WiFi` itself. `WifiController` is the example: `loop()` passes in `millis()` and `WiFi.status()` and carries out the returned action, and `test/test_wifi_controller` drives it with a simulated access point to replay scenarios such as a router power cycle.
- A new test suite is a new folder `test/test_<name>/` with a `test_main.cpp` that defines `setUp`, `tearDown` and `main`. Each folder builds as its own program.
- Cover the rejection paths (bad addresses, out-of-range pins, malformed input) as well as the success path.
- The protocol messages and Noise test vectors shared with the server are in `common/fixtures/esp32/`. Native tests find that folder through the `SPROOT_PROTOCOL_FIXTURES_DIR` define.

## Device rules

These come from the Noise spike on a real board:

- Replies go out from the request handler. Deferred replies and events go out from `DeviceSocket`'s sender task, which checks `canSend()`; events may be dropped, replies never are. A failed send ends the session. `setCloseClientOnQueueFull(false)`, so the device decides.
- Sensor reads never run in a request handler: the DS18B20 conversion alone takes 750 ms. Ops answer from `SensorCache`, and the first request for a sensor waits for its first read.
- The PSA wrapper passes a valid pointer for every empty buffer, since the ESP32's GCM driver rejects a null one even at length 0. A boot self-test in the key generation task runs the Noise test vector and an empty payload on PSA.
- X25519 takes about 134 ms in software, so the next ephemeral key pair is generated in the background after each handshake.
- A recorded first handshake message can be replayed to complete a handshake, so a session replaces the others, receives events and counts as hearing from Sproot (which holds off the output failsafe) only once its first message after the handshake decrypts (`DeviceSession::confirmed()`).
- The device keeps 3 connections. One that is not confirmed within 5 s of opening is closed, each peer address keeps at most one unconfirmed connection, and when every slot is taken a new connection closes the oldest unconfirmed one (`planAdmission`), so a client without the key cannot lock Sproot out by holding slots.
- Every closed session is logged with its reason, and the reason goes in the WebSocket close frame.
- A device with no key refuses every handshake. Wi-Fi modem sleep stays off.

## CI

`.github/workflows/Firmware.yaml` runs on every push: the native tests, and a full firmware build.

## Releases

The server serves the firmware committed in `server/static/firmware/esp32/` to the browser flasher, and sends it to devices updating over the air in `updateChunk` ops over their encrypted connection; `manifest.json` holds the version, size and SHA-256 of `firmware.bin`; the server sends the size and SHA-256 in `updateBegin`, and the device checks the image against them before switching to it. To publish, bump `VERSION` in `src/Version.h`, run `npm run release:esp32` from the repository root (`scripts/release-firmware.mjs`), and commit `src/Version.h` with the updated files. The script refuses a version that is not higher than the published one, since devices only update to a higher version. The README's "Publishing a firmware release" section has the full steps.
