# AGENTS.md

Sproot is a greenhouse controller and monitor that runs on a Raspberry Pi. An Express API drives sensors and outputs (relays, PWM, smart plugs, ESP32 subcontrollers) and runs automations; a React client displays and configures them.

Each workspace, and `esp32/`, has its own `AGENTS.md` with details specific to it.

## Layout

| Path | What it is |
|---|---|
| `common/` | Shared TypeScript: types, database row types (`SDB*`), constants and utilities used by both server and client |
| `server/` | Express 5 REST API, Knex/PostgreSQL, hardware integration, automations |
| `client/` | React 19 + Vite frontend |
| `docs/` | Docusaurus site with end-user documentation, served at `/docs` |
| `api_spec/openapi_v2.yaml` | OpenAPI contract for `/api/v2` |
| `esp32/` | PlatformIO firmware for the ESP32 subcontrollers, with native unit tests; not an npm workspace |
| `camera/` | Python (FastAPI) camera service, run as its own container |
| `gateway/` | nginx image that serves the built client and docs and proxies `/api` to the server |
| `postgres/` | PostgreSQL 18 + TimescaleDB image used by compose and CI |
| `observability/` | Grafana dashboard and alert rules for Sproot's telemetry, as provisioning files |

## Commands

Run from the repository root unless noted. Node 26.15.1 (`.nvmrc`) with npm 12.2.3 (`packageManager`); Node bundles npm 11, so install it with `npm install -g npm@12.2.3`. CI and the Dockerfiles do the same.

npm 12 blocks dependency install scripts unless the root `package.json` `allowScripts` lists them. When `npm ci` warns about a new one, record a decision with `npm install-scripts approve --no-allow-scripts-pin <pkg>` or `npm install-scripts deny <pkg>`.

| Task | Command |
|---|---|
| Install | `npm ci` |
| Build everything | `npm run build` (workspace order: common, server, client, docs) |
| Build server or client with common | `npm run build:server`, `npm run build:client` |
| Unit tests (common + server + client) | `npm test` |
| Integration tests: API and database (needs Postgres) | `npm run test:integration` |
| Unit test coverage (common + server + client) | `npm run coverage` |
| Camera test coverage (needs the camera's Python test packages) | `npm run coverage:camera` |
| ESP32 firmware unit test coverage (needs `pio` and `gcovr`) | `npm run coverage:esp32` |
| Format | `npm run prettier:write` |
| Check formatting | `npm run prettier:check` |
| Lint | `npm run lint` |
| Everything CI checks (format, lint, unit, API) | `npm run check` |
| ESP32 firmware unit tests (needs `pio`) | `npm run test:esp32` |
| ESP32 firmware build (needs `pio`) | `npm run build:esp32` |
| Publish an ESP32 firmware release to `server/static/firmware/esp32/` (needs `pio`) | `npm run release:esp32` |
| Server dev mode | `npm run start:dev:server` |
| Client dev server (port 5173) | `npm run start:dev:client` |

The root format check prints one result per workspace; judge it by its exit code, not its last line.

`npm run lint` runs ESLint (flat config, `eslint.config.*` in each workspace) and fails on any error or warning. Prefix intentionally unused names with `_`. Don't use `any`: in tests, type mocks with sinon stub types, `Partial<T>` or `as unknown as T`; `server/src/test/stubs.ts` has `DeepStubbed<T>` and `MockSprootDB` for nested repository stubs.

## Running locally

- Postgres: `sudo docker compose -f docker-compose.yaml.development up -d postgres pgadmin`. The server also needs `psql` (`postgresql-client`) on the host for database maintenance.
- The server reads `server/.env`, then the committed `server/.env.development`. dotenv keeps the first value it finds, so `server/.env` overrides the template.
- No hardware is needed. Sensors and outputs that are not present fail to read; the server still boots and serves.
- The client's dev server proxies `/api/` to `API_PROXY_TARGET` (default `http://localhost:3000`), so it works from any address the dev server is reachable on.
- The full container stack is `docker-compose.yaml.development`. Its server container does not start the app; exec in and run `npm run start:dev` in `/sproot/server`.

## Shared code and build order

- Imports of shared code use `@sproot/common/<path>` (some older files use `@sproot/<folder>/<path>`). There is no package index; import the concrete module.
- The server resolves `@sproot/*` to `common/dist`, the client to `common/src`. After changing `common`, rebuild it before running or testing the server. The root build scripts and `server`'s own build do this through project references.

## Testing

- Unit tests are `*.spec.ts` files in `test/` folders next to the code. `common` and `server` run them with mocha and ts-node, the client with Vitest.
- Integration tests live in `server/src/test/` and need a running Postgres. They boot the real app against a Postgres database named `sproot-test`, created and migrated automatically, and touch nothing else except `MigrationRoundTrip.spec.ts`, which creates and drops its own scratch database.
  - API tests: one spec file per domain in `server/src/test/api/` (`outputs.spec.ts`, `sensors.spec.ts`, `automations.spec.ts` and so on).
  - Database tests: the spec files directly in `server/src/test/` (`RetentionPolicies.spec.ts`, `MigrationRoundTrip.spec.ts`, `AutomationConditionQueries.spec.ts` and so on), which exercise migrations, TimescaleDB policies and repository queries against real Postgres.
- All integration spec files share one app and one seeded database, and run in no fixed order. Keep each file independent: clean up what a test creates, and use the id a create request returns instead of assuming the next id.
- ESP32 firmware tests are PlatformIO Unity tests in `esp32/test/`, run on the host with `npm run test:esp32`. They are not part of `npm test`, since they need PlatformIO. See `esp32/AGENTS.md`.
- Client tests cover logic and individual components; see `client/AGENTS.md`. They run in jsdom, which does no layout, so also check visual changes in the browser through the dev server.
- Every change to server code comes with tests, including small fixes made along the way. Add or update unit tests for the code you changed, and add API tests to the matching file in `server/src/test/api/` when the change can be reached through `/api/v2`. Cover the failure paths (validation errors, missing records) as well as the success path.

## CI and releases

- `Test.yaml`, on every push: Prettier check, ESLint, and the unit and integration tests (API and database, against a Postgres container) as parallel jobs. Each job has a 5 minute limit. A new push to the same branch cancels the run still in progress.
- `Firmware.yaml`, on every push: the firmware's native unit tests (5 minute limit) and a full ESP32 build (10 minute limit, since a cold toolchain download is slow).
- `SystemTest.yaml`, on pull requests to `main`: builds and starts the production compose stack.
- `Publish-Release.yaml`, on `v*` tags: the tag must match the root `package.json` version and point to a commit on `main`. Builds and pushes `ghcr.io/ipswich/sproot-server`, `-client`, `-camera` and `-postgres`, reusing unchanged layers from a `:buildcache` tag on each image.
- Dependabot (`.github/dependabot.yml`) opens weekly pull requests to update the GitHub Actions used in the workflows.
- Pull requests are squash-merged, so the PR title becomes the commit subject on `main`.

## Instructions For Any Changes

- Name branches `<domain>/<short-kebab-description>`, for example `ci/publish-camera-postgres-images` or `fix/create-zone-and-address`. Domains: `feat` (new features), `fix` (bug fixes), `refactor`, `chore` (dependencies, tooling, lint), `ci` (workflows and release automation), `docs` (the `docs/` site).

- ALWAYS ask before making a commit. Never make a commit without asking first.
- ALWAYS run `npm run prettier:write` from the repository root before committing, then confirm `npm run prettier:check` exits 0. CI fails on any formatting difference.
- ALWAYS ask before reverting or rolling back changes to a previous commit. This is potentially extremely destructive, and should not be done without asking first.

## Code Comments

These rules apply to comments in every source and config file in `common/`, `server/`, `client/`, and `gateway/` (TypeScript, TSX, YAML, Dockerfiles, env templates, nginx config), however the file is edited. They do not apply to the end-user prose in `docs/`.

### 1. Comment on How the Code Works, Nothing Else
* **Rule:** A comment explains what the code does or why it is written that way. Nothing else belongs there.
* **Never include:** suggestions for future work, alternatives that were considered and rejected, opinions on the design, history of what the code used to do, or the bug that prompted the change.
* **Action:** Put history and motivation in the commit message or PR description. File suggestions and follow-up ideas as a PR comment or a GitHub issue, not as a code comment.

### 2. Default to No Inline Comment
* **Rule:** Do not add a comment inside a function body unless the code is genuinely unintuitive: a non-obvious ordering constraint, a workaround for external behaviour (a library, the database, the hardware), a value that looks wrong but isn't.
* **Test:** If the comment restates the line below it, delete the comment.
* **Action:** Prefer a clear name over a comment. Renaming a variable or extracting a well-named function is always better than explaining the original.

### 3. Keep JSDoc Short
* **Rule:** A `/** ... */` block is one or two sentences. Add a second paragraph only for a rule a reader cannot infer from the signature and body.
* **Avoid:** restating parameter names in prose, listing every failure mode that motivated the function, or narrating the call chain.
* **Omit:** `@param` and `@returns` tags that only repeat the parameter name in words, and type annotations in tags (`@param {string}`). TypeScript already carries the types.

### 4. Write Plainly
* **Rule:** State the fact. Do not use emphasis markers (`*word*`), rhetorical framing ("worth knowing", "the trap here is", "this is load-bearing"), or second-person instruction to the reader.
* **Goal:** A comment should read like the rest of the codebase, not like a review note or a chat message.

## Plans and Specs

- NEVER write plans, specs, or implementation documents to the `docs/` directory. It is the Docusaurus project for the public documentation and must only contain end-user or API documentation.
- Write plans and specs to `.plans/` at the repository root. It is git-ignored.
