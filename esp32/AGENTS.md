# esp32/AGENTS.md

PlatformIO firmware for the ESP32 subcontrollers. The values and rules in the root `AGENTS.md` apply here. The [README](../README.md#the-esp32-firmware) covers setup, flashing and publishing a release.

## Where code goes

- Logic goes in `lib/sproot_core/`, which is plain C++ with no `Arduino.h`, `String` or hardware libraries, so it can be tested without a board. ArduinoJson is allowed.
- Code in `src/` stays thin: read the message, call `sproot_core`, call the hardware, send the reply.
- Logic that depends on time or hardware state takes it as an argument and returns what to do, as `WifiController` does, instead of calling `millis()` or `WiFi` itself.
- The protocol is defined in `common/src/esp32/Protocol.ts`. Its shared fixtures are in `common/fixtures/esp32/`.

## Tests

- Run `pio test -e native`. Without `-e native`, PlatformIO also tries the ESP32 environment, which needs a board.
- Each suite is a folder `test/test_<name>/` with a `test_main.cpp` that defines `setUp`, `tearDown` and `main`.
- Cover rejected input: bad addresses, out-of-range pins and malformed messages.
- The native tests link OpenSSL, so they need its development package (`libssl-dev`).

## Device constraints

Learned on real hardware. The native tests do not catch a violation of most of these.

- Never read a sensor in a request handler: a DS18B20 conversion alone takes 750 ms. Requests are answered from `SensorCache`.
- Deferred replies and events go out from `DeviceSocket`'s sender task. Events may be dropped. A reply that cannot be sent ends the session.
- A session replaces the others, receives events and holds off the output failsafe only once `DeviceSession::confirmed()` is true, because a recorded first handshake message can be replayed.
- The device keeps three connections. `planAdmission` decides which one closes, so that a client without the key cannot lock Sproot out.
- X25519 takes about 134 ms, so the next key pair is generated in the background.
- Pass the PSA crypto functions a valid pointer even for an empty buffer: the GCM driver rejects null at length 0.
- Hash with `SHA2Builder`. mbedTLS 4's low-level hash headers are not public.
- Wi-Fi modem sleep stays off.
- Over-the-air updates never replace the bootloader or the partition table. After changing the platform version, test on a real device, including one over-the-air update.
