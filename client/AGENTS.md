# client/AGENTS.md

The React frontend. See the root `AGENTS.md` for commands, build order and repository rules.

## Stack

React 19, React Router 7 (`createBrowserRouter` data routes, defined in `src/main.tsx`), TanStack Query 5, Mantine 9 with `@mantine/charts`, and Vite 8 (`vite.config.ts` in this folder).

## Where things are

- `src/routes/`: one folder per page, plus `settings/` for the configuration pages. Route loaders fetch initial data.
- `src/requests/`: every API call, in one file per domain (`outputs.ts`, `journals.ts` and so on). Add new calls there with `requestAsync` from `api.ts`, which throws an `ApiError` with the server's reason when a request is refused, rather than calling `fetch` from components.
- `src/requests/apiFetch.ts`: the `fetch` those calls use. It sends the header that changes need, and opens the login page on a 401.
- `src/session/useSession.ts`: the logged-in user. Hide or disable a control the user's role does not allow with `useHasRole`; the server is what enforces roles.
- `src/components/`: shared components. `src/shell/`: header and navigation.

## Buttons in forms and dialogs

End a form or dialog with `FormButtons` from `src/components/`. It puts the negative button (cancel, close, reset, delete) on the left edge and the positive one (save, confirm, next, done) on the right edge, on phones too. A button on its own stays on its side.

Full-width buttons are for the login page and the builders inside the automation editor. In list rows, edit or save comes before delete, both on the right.

## Imports

- Shared code: `@sproot/common/<path>`, resolved to `../common/src`, so the dev server compiles it directly and does not need `common` built first.
- Client modules: `@sproot/sproot-client/src/<path>`.

## API address

`VITE_API_SERVER_URL` is empty in `.env.development`, so requests go to the page's own origin. The dev server proxies `/api/` to `API_PROXY_TARGET` (default `http://localhost:3000`). Override either in `.env.development.local`, which is git-ignored and takes precedence; `.env.local` does not override `.env.development`. Production builds do not read `.env.development`; the gateway serves the client and API on one origin.

## Telemetry

`index.html` loads `/telemetry-config.js` before the app. The gateway writes it at startup, with tracing on only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set; the copy in `public/` has it off. When it is on, `src/telemetry/TelemetryConfig.ts` loads `BrowserTelemetry.ts` as a separate chunk before the router starts, which traces the page load, every `fetch` (passing `traceparent` to the API), Web Vitals and errors (uncaught ones, unhandled rejections, and those passed to `reportError`, which the router's error page does), and posts spans to `/otlp/v1/traces` on the page's own origin. `UrlTemplate.ts` adds `url.template` to each `fetch` span, the path with IDs replaced, which the Sproot client dashboard groups requests by. Setting `OTEL_EXPORTER_OTLP_ENDPOINT` in `.env.development.local` makes the dev server do the same.

## Testing

Tests run with Vitest in jsdom, configured in `vite.config.ts`: `npm test` once, `npm run test:watch` while working, `npm run coverage` for coverage. Add tests for logic you add or change, and for components whose behaviour matters.

- Logic tests are `*.spec.ts` and component tests `*.spec.tsx`, in a `test/` folder next to the code. Import `describe`, `it`, `expect` and `vi` from `vitest`; there are no globals.
- Render components with `renderWithProviders` from `src/test/render.tsx`, which adds the Mantine, React Query and router providers. Find elements by role or label and click with `@testing-library/user-event`.
- Replace the API with `stubApi` from `src/test/api.ts`, which answers `fetch` and records the requests, so the code in `src/requests/` runs too.
- Use `chooseOption` and `setNumber` from `src/test/forms.ts` for Mantine's `Select` and `NumberInput`, and `confirmDelete` for a `ConfirmDeleteButton`. `automations/Conditions/ConditionTypes/test/` has examples of whole forms.
- Keep rules such as validation, text and request building in plain functions outside the component, as `timeConditionForm.ts` does, and test their edge cases there. Component tests then only need to show that the form is wired to them.
- `src/test/setup.ts` stands in for browser APIs that Mantine needs and jsdom lacks. Add to it when a component fails on a missing one.

jsdom does no layout, so check how changes look in the browser through `npm run start:dev`. Run `npm run build` to type-check, tests included, and `npm run lint` to lint. The React Compiler rules `react-hooks/set-state-in-effect` and `react-hooks/preserve-manual-memoization` are off until component tests cover more of the client.
