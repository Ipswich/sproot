# server/AGENTS.md

The Express 5 API. See the root `AGENTS.md` for commands, build order and repository rules.

## Where things are

- `src/index.ts` starts the server on port 3000, on every interface unless `LISTEN_ADDRESS` is set (the production compose file sets loopback); `src/program.ts` builds the app, loads env files and wires dependencies.
- `src/api/v2/ApiRootV2.ts` registers every router under `/api/v2`. All routes except `ping`, `docs` and `authenticate` are registered after `authenticateMiddleware`, so they need a session while `AUTHENTICATION_ENABLED` is `true`.
- `src/authentication/` holds accounts, sessions and login. A session is a random token stored only as a hash in `user_sessions`; browsers send it in a cookie, scripts as a bearer token. The logged-in user is in `response.locals.user`.
- Browsers must send `X-Sproot-Request` with every change, even while authentication is off (`src/api/v2/middleware/RejectOtherOrigins.ts`). The API sends no CORS headers, so other websites can neither send it nor read responses.
- Each route needs a minimum role (viewer, operator or admin). `ApiRootV2.ts` sets the roles for reading and writing per router, and single routes add `requireRole`. The spec repeats it as `x-minimum-role`, and `ApiRootV2.spec.ts` fails when the two differ. Routes that hold a response open, such as streams, also use `endStreamWithSession`.
- `src/resetAdmin.ts` is a command, not part of the server. It resets the default user from the environment. The production image has no `server/package.json`, so it is run as `node dist/resetAdmin.js`.
- `src/database/SprootDB.ts` implements `ISprootDB` (`src/database/ISprootDB.ts`); most data access goes through it.
- `src/system/CronJobs.ts` creates the scheduled jobs: automations, database updates, backups, camera maintenance and the history purge.
- `src/logger.ts` configures winston.
- `src/telemetry/Telemetry.ts` starts OpenTelemetry only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set, and never under test. `program.ts` starts it right after dotenv and before every other import, because instrumentation patches modules as they are first required. Traces, metrics and winston logs go to the OTLP endpoint, and a log written during a traced request carries its trace context. The resource carries `service.version` from `SPROOT_VERSION`, which release images set. Sproot's own metrics are recorded through `src/telemetry/Metrics.ts` and `SystemMetrics.ts` (including TimescaleDB job runs and free disk space), `PostgresMetrics.ts`, which reports what Postgres says about itself, and `EntityMetrics.ts`, which reports the names that dashboards join to other metrics by id. They use the global meter and do nothing while telemetry is off; tests read them with `InMemoryTelemetry`. Wrap every process the server spawns in `trackChildProcess` from `ChildProcesses.ts`, which records its run time, outcome, CPU time and memory. Spans for background work come from `src/telemetry/Spans.ts`. Timers, sockets and listeners that outlive a request are created inside `detachFromTrace`, so they do not keep the request's trace. `src/telemetry/Profiling.ts` sends CPU and heap profiles to Pyroscope only when `PYROSCOPE_SERVER_ADDRESS` is set, independently of the OTLP endpoint, and loads the client's native module only then.

## API changes

Routes are described in `../api_spec/openapi_v2.yaml`, which also serves the docs at `/api/v2/docs`. Keep the spec in step with route changes; with `OPENAPI_VALIDATE_REQUESTS=true` the server validates requests against it.

## Database and migrations

- Migrations are in `src/database/migrations/`, named `YYYYMMDDHHMMSS_kebab-description.ts`.
- Development and production load migrations from `dist`, so a new migration needs a rebuild: restart `npm run start:dev`, which builds first. nodemon's automatic restart does not rebuild.
- Tests load migrations from `src` instead, against the separate `sproot-test` database.
- `DATABASE_NAME` overrides the database name, which otherwise comes from `NODE_ENV` (`sproot-development`, `sproot-test`).

## Environment

`server/.env.development` lists every variable the server needs; a git-ignored `server/.env` overrides it. Every request to a camera carries a token made from `INTERSERVICE_AUTHENTICATION_KEY` (`src/camera/CameraRequestHeaders.ts`), which the camera service checks when `CAMERA_REQUIRE_AUTHENTICATION` is `true`.

Outbound notifications go through an Apprise API server (the `apprise` compose service) at `APPRISE_URL`. The compose files default it to the local `apprise` service and take it from the environment, so a separate Apprise host needs only `APPRISE_URL` set and the `apprise` service scaled to 0. When it is unset in the server process, delivery is disabled: destinations can still be managed, and sending a test returns 503. Integration tests run without it and point the app at a fake Apprise server (`src/notifications/test/FakeAppriseServer.ts`) where they need one.

## Hardware

- PCA9685 (relays and PWM over I2C), TP-Link smart plugs (`tplink-smarthome-api`), ESP32 subcontrollers over an encrypted WebSocket (`src/esp32/`: a Noise handshake, then JSON requests; one `ESP32Connection` per subcontroller in `ESP32ConnectionRegistry`).
- Sensors: DS18B20, BME280, and ADS1115 for analog sensors such as capacitive moisture probes.
- Devices that are absent fail to read and are logged, and the server keeps running.

## Tests

- `npm test` runs unit tests: `src/**/*.spec.ts`, excluding `src/test/`. `src/test/unitSetup.ts` calls `sinon.restore()` after every unit test, so create stubs in `beforeEach` or the test, not in `before`. HTTP calls are mocked with `nock`, TP-Link devices with `tplink-smarthome-simulator`.
- `npm run test:integration` runs `src/test/` with `src/test/setup.ts`, which starts the real app on a random port with the PCA9685 driver stubbed. The API specs are in `src/test/api/`, one file per domain, and the database specs are directly in `src/test/`; `src/test/utils.ts` has shared helpers such as `validateMiddlewareValues` and `waitForOutputAsync`.
