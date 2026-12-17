# ESP32 protocol fixtures

Example messages and test vectors for the protocol between Sproot and its ESP32 subcontrollers, defined in `common/src/esp32/Protocol.ts`. The common unit tests, the server tests and the firmware's native tests all read these files, so the two ends check against the same cases.

## `protocol-messages.json`

The protocol constants (`noiseProtocolName`, `protocolVersion`, `prologue`, `serialLinePrefix`), then one list of cases per message kind:

| List             | Messages                                    | Extra field                                                             |
| ---------------- | ------------------------------------------- | ----------------------------------------------------------------------- |
| `requests`       | Requests from Sproot, inside Noise frames   |                                                                         |
| `replies`        | Replies from the device                     | `op`: the op of the request waiting for this id, or `null` when none is |
| `events`         | Events from the device                      |                                                                         |
| `serialCommands` | Serial lines from the browser to the device |                                                                         |
| `serialReplies`  | Serial lines from the device to the browser | `command`: the command being answered                                   |

Each case has:

- `name`: what it shows
- `valid`: whether the receiver accepts it
- `message` or `text`: the message as a JSON value, to be serialized before use, or the exact text received. Malformed messages and all serial lines use `text`; a serial line's text includes the `@sproot ` prefix.
- `reason`, for an invalid case: the `ValidationFailureReason` in `common/src/esp32/ProtocolValidation.ts`. For requests and serial commands it is also the error code the device replies with.
- `id`, for an invalid case: the id the rejection carries, or `null` when the id could not be read.

## `noise-nnpsk0-vectors.json`

The `Noise_NNpsk0_25519_AESGCM_SHA256` and `Noise_NNpsk0_25519_ChaChaPoly_SHA256` test vectors from the cacophony test vector set (`vectors/cacophony.txt` in https://github.com/haskell-cryptography/cacophony), in its format. Sproot uses the AESGCM one; the ChaChaPoly one matches ESPHome's cipher. Each vector gives the prologue, pre-shared key, both ephemeral keys, the handshake hash and six messages: two handshake messages, then four transport messages alternating between initiator and responder.
