# client/AGENTS.md

The React frontend. See the root `AGENTS.md` for commands, build order and repository rules.

## Stack

React 19, React Router 7 (`createBrowserRouter` data routes, defined in `src/main.tsx`), TanStack Query 5, Mantine 9 with `@mantine/charts`, and Vite 8 (`vite.config.ts` in this folder).

## Where things are

- `src/routes/`: one folder per page, plus `settings/` for the configuration pages. Route loaders fetch initial data.
- `src/requests/requests_v2.tsx`: every API call. Add new calls here rather than calling `fetch` from components.
- `src/components/`: shared components. `src/shell/`: header and navigation.

## Imports

- Shared code: `@sproot/common/<path>`, resolved to `../common/src`, so the dev server compiles it directly and does not need `common` built first.
- Client modules: `@sproot/sproot-client/src/<path>`.

## API address

`VITE_API_SERVER_URL` is empty in `.env.development`, so requests go to the page's own origin. The dev server proxies `/api/` to `API_PROXY_TARGET` (default `http://localhost:3000`). Override either in `.env.development.local`, which is git-ignored and takes precedence; `.env.local` does not override `.env.development`. Production builds do not read `.env.development`; the gateway serves the client and API on one origin.

## Telemetry

`index.html` loads `/telemetry-config.js` before the app. The gateway writes it at startup, with tracing on only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set; the copy in `public/` has it off. When it is on, `src/telemetry/TelemetryConfig.ts` loads `BrowserTelemetry.ts` as a separate chunk before the router starts, which traces the page load, every `fetch` (passing `traceparent` to the API), Web Vitals and errors (uncaught ones, unhandled rejections, and those passed to `reportError`, which the router's error page does), and posts spans to `/otlp/v1/traces` on the page's own origin. `UrlTemplate.ts` adds `url.template` to each `fetch` span, the path with IDs replaced, which the Sproot client dashboard groups requests by. Setting `OTEL_EXPORTER_OTLP_ENDPOINT` in `.env.development.local` makes the dev server do the same.

## Testing

There is no automated test suite. Run `npm run build` to type-check and `npm run lint` to lint, and check changes in the browser through `npm run start:dev`. The React Compiler rules `react-hooks/set-state-in-effect` and `react-hooks/preserve-manual-memoization` are off until component tests exist.
