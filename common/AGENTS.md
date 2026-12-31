# common/AGENTS.md

TypeScript that the server and client must agree on. The values and rules in the root `AGENTS.md` apply here.

- Put something here only when both sides use it, or when it defines a contract: `SDB*` types mirror database rows, `src/api/` holds the `/api/v2` types, with those in `Schemas.ts` generated from `api_spec/`, and `src/esp32/` is the protocol with the subcontrollers.
- The client bundles what it imports from here, so those modules must not use Node-only APIs. `Crypto.ts` and `InterserviceAuthentication.ts` are server-only.
- The server sees a change here only after `npm run build`.
- `fixtures/esp32/` is read by the common, server and firmware tests. A protocol change updates the fixtures, both implementations and all three sets of tests.
