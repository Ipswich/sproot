# server/AGENTS.md

The Express API, automations and hardware integration. The values and rules in the root `AGENTS.md` apply here.

## Hardware

- A device that is absent or stops responding is a normal state: log it and carry on.
- TP-Link power strips such as the HS300 stop responding when called too often. Avoid adding calls or making existing ones more frequent.

## API changes

- Update the spec in `api_spec/` in the same change as the route. Each domain has a file with its paths and schemas, and `common.yaml` has what several domains use. Refer to its error responses unless an operation needs to say something more specific. A new path also needs a line in `openapi_v2.yaml`.
- The server and its tests read the bundled spec in `api_spec/dist`. `npm run build:spec` rebuilds it, as do `npm run build` and the test scripts.
- After changing a schema, run `npm run generate:api-types` here and commit `Schemas.ts`. A unit test fails when it is out of date.
- An operation with query parameters needs an `x-query-type`, which names the type generated for them. Read them in the handler with `readQuery`.
- `validateRequest` refuses requests that differ from the spec before a handler runs, so put types, ranges, lengths and allowed values there. A handler checks what the spec cannot express: rules across fields, and whether something exists.
- The integration tests fail when a JSON response differs from the spec.
- Every route needs a minimum role. `ApiRootV2.ts` sets it per router, and single routes add `requireRole`. Repeat it in the spec as `x-minimum-role`; `ApiRootV2.spec.ts` fails when the two differ.
- A route that holds its response open, such as a stream, also uses `endStreamWithSession`.

## Database types

- `src/database/Rows.ts` has a `...Row` type for each table, with exactly its columns. Change it together with the migration. `RowTypes.spec.ts` fails when the two differ.
- Repositories convert rows to and from the types the rest of the server uses, which live next to the code that uses them. ESLint refuses row imports outside `src/database/`.
- Name a type `...Configuration` when the server builds a running object from it, such as `SensorConfiguration` for a sensor. Otherwise use the plain name, such as `Journal`. "Settings" means the app's settings.
- In a file that also needs the API type of the same name, import that one as `...Response`.
- In repositories, start queries with `this.table(...)`, or `queryTable(...)` in a transaction, so their columns are checked. Joins and aggregates use `this.connection` and are not checked.

## Migrations

- Name them `YYYYMMDDHHMMSS_kebab-description.ts`. Knex records them by filename, so never rename one that has been released.
- Development and production load migrations from `dist`, and nodemon does not rebuild it. Restart `npm run start:dev` after adding one. Tests load them from `src`.

## Processes and telemetry

- Telemetry must start before other modules load, so the import order at the top of `program.ts` matters.
- Wrap every process the server spawns in `trackChildProcess`.
- Create timers, sockets and listeners that outlive a request inside `detachFromTrace`.
- The production image has no `server/package.json`, so commands run there as `node dist/<file>.js`, not as npm scripts.

## Tests

- Every server change comes with tests. Unit tests are `*.spec.ts` files in a `test/` folder next to the code. A change that can be reached through `/api/v2` also gets a test in the matching file in `src/test/api/`.
- Changes to migrations, TimescaleDB policies or complex queries get a test against real Postgres, directly in `src/test/`.
- Integration specs share one app and one seeded database, and run in no fixed order. Clean up what a test creates, and use the id a create request returns.
- `sinon.restore()` runs after every unit test, so create stubs in `beforeEach` or in the test, not in `before`.
- `src/test/stubs.ts` has typed stubs for the database. Mock HTTP with `nock`, TP-Link devices with `tplink-smarthome-simulator`, and Apprise with `FakeAppriseServer`.
