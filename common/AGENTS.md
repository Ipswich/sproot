# common/AGENTS.md

TypeScript that the server and client must agree on. The values and rules in the root `AGENTS.md` apply here.

- Put something here only when the server and the client both use it, tests included. This applies to each export, not just to each file. Code that one side uses lives on that side.
- Two contracts are kept whole, even where only one side uses a part. `src/api/v2/Schemas.ts` holds the `/api/v2` types and is generated from `api_spec/`. `src/esp32/Protocol.ts` and `ProtocolValidation.ts` define the protocol with the subcontrollers, which the firmware implements too.
- The client bundles what it imports from here, so those modules must not use Node-only APIs.
- The server sees a change here only after `npm run build`.
- `fixtures/esp32/` is read by the common, server and firmware tests. A protocol change updates the fixtures, both implementations and all three sets of tests.
