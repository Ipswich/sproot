# AGENTS.md

Sproot is a greenhouse controller and monitor that runs on a Raspberry Pi. It keeps living plants alive, often unattended, on small and unreliable hardware. The [README](README.md) covers the architecture and how to run everything; this file covers what matters when changing it. Most folders have their own `AGENTS.md` with rules specific to them.

## Values

1. **Stability comes first.** Decide how a change fails before deciding how it works. A missing sensor, an unreachable device or a failed job must not stop the server, the other devices or the automations. Keep each failure contained, log it, recover without help, and leave outputs in a known state.
2. **Respect the hardware.** The Pi, the ESP32s and network devices such as smart plugs are easily overloaded. Treat every extra poll, connection, query and disk write as a cost, and point out new ones in the pull request.
3. **Tests are part of the change.** Server work without them is unfinished, small fixes included. Cover the failure paths as well as the success path.
4. **Let the code speak.** Clear names and structure come before explanation. See [Comments and JSDoc](#comments-and-jsdoc).
5. **The product has one voice.** UI labels are short, plain and technical, and make sense on their own. Descriptions say what an option does in general, not what its current values mean. List new or changed user-facing text in the pull request so the maintainer can approve the wording.
6. **The operator is in charge.** Don't warn about, validate or work around a deliberate configuration choice, including default secrets left in place. Prefer a sensible default to another setting.

## Comments and JSDoc

These apply to all code and config files, and to comments you touch as well as ones you add.

**Inline comments** are the exception. Write one only for something a reader cannot readily see in the code: an ordering constraint, a workaround for a library, the database or a device, or a value that looks wrong but isn't. If a better name or a small function would remove the need, do that instead.

**JSDoc** is useful and is maintained like code. Use it to state what a signature cannot: purpose, units, what `null` means, side effects, or a rule callers must follow. Update it in the same change as the code it describes. One or two sentences is usually enough. Leave it off when it would only repeat the name, the type or a convention used everywhere.

Neither is a place for:

- a retelling of the next line
- history, the bug that prompted the change, or rejected alternatives, which belong in the commit message or pull request
- future work, which belongs in an issue
- commented-out code
- emphasis, asides or advice to the reader

## Traps

- The server uses `common/dist`, while the client uses `common/src`. Rebuild `common` after changing it, or the server runs against the old code. `npm run build:server` and the server's test scripts do this.
- `api_spec/dist` is built from the files in `api_spec/`. Change those, never the bundle.
- Import shared code by module, as `@sproot/common/<path>`. There is no package index.
- The project uses npm 12, but Node bundles an older one. npm 12 blocks dependency install scripts unless `allowScripts` in the root `package.json` lists them. Record a decision with `npm install-scripts approve --no-allow-scripts-pin <pkg>` or `npm install-scripts deny <pkg>`.
- `docs/` is the public documentation site. Plans and specs go in `.plans/`, which is git-ignored.

## Checking a change

Run these from the repository root.

| Command | What it covers |
|---|---|
| `npm run prettier:write` | Formatting, in the npm workspaces only |
| `npm run check` | Formatting, lint, unit tests and integration tests |
| `npm run test:esp32` | Firmware unit tests (needs `pio`) |
| `npm run coverage:camera` | Camera tests (needs its Python test packages) |

Integration tests need `postgresql-client` on the host and a running Postgres: `sudo docker compose -f docker-compose.yaml.development up -d postgres`. No sensors or other hardware are needed to run the server or any test.

Pull requests do not build the server and camera images or start the containers together. The "Build Test" workflow does, after a merge to `main`. For a change to a Dockerfile, the production compose file or production dependencies, run it on the pushed branch first: `gh workflow run "Build Test" --ref <branch>`.

Don't use `any`, in tests either. Prefix intentionally unused names with `_`.

## Branches and pull requests

- Name branches `<domain>/<short-kebab-description>`, where the domain is `feat`, `fix`, `refactor`, `chore`, `ci` or `docs`.
- Pull requests are squash-merged, so the title becomes the commit subject on `main`.
