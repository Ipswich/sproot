# common/AGENTS.md

Shared TypeScript used by both the server and the client. See the root `AGENTS.md` for commands and repository rules.

## What belongs here

- `src/database/`: the `SDB*` types, which mirror database rows.
- `src/api/`: request and response types for `/api/v2`.
- `src/automation/`, `src/outputs/`, `src/sensors/`, `src/system/`: domain types and lists that the server and client must agree on, such as reading types and condition types.
- `src/utility/`: constants and helpers, including `InterserviceAuthentication` for the camera service.
- `src/esp32/`: the protocol between the server and the ESP32 subcontrollers (Noise constants, ops, events, error codes, serial provisioning messages) and the validation the server applies to what a device sends.
- `fixtures/esp32/`: example protocol messages and the Noise test vectors, read by the common, server and firmware tests. Its `README.md` describes the format.

## Rules

- There is no package index. Consumers import concrete modules, such as `@sproot/common/database/SDBSensor`.
- The server consumes `dist`, so a change here reaches the server only after `npm run build`. The client consumes `src` directly.
- The client bundles whatever it imports from here. Modules it imports must not depend on Node-only APIs; `Crypto.ts` and `InterserviceAuthentication.ts` use Node's `crypto` and are server-only.

## Tests

`npm test` runs `src/**/*.spec.ts` with mocha and ts-node.
