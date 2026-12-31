# client/AGENTS.md

The React frontend, built with Mantine and TanStack Query. The values and rules in the root `AGENTS.md` apply here.

## Conventions

- API calls go in `src/requests/`, one file per domain, and use `requestAsync`. Components never call `fetch`.
- Type sensor, output, automation, notification, camera, subcontroller and journal requests and responses with `@sproot/common/api/v2/Schemas`, which is generated from the API spec. Other domains still use `SDB*` types until their part of the spec is strict.
- Hide or disable a control the user's role does not allow with `useHasRole`. The server is what enforces roles.
- End a form or dialog with `FormButtons`: the negative button (cancel, close, reset, delete) on the left edge and the positive one (save, confirm, next, done) on the right, on phones too. A button on its own stays on its side.
- Full-width buttons are only for the login page and the builders inside the automation editor.
- In list rows, edit or save comes before delete, both on the right.
- Import client modules as `@sproot/sproot-client/src/<path>`.

## Local settings

Override the dev server's settings in `.env.development.local`. `.env.local` does not override `.env.development`.

## Tests

- Test the logic you add or change, and the components whose behaviour matters. Specs go in a `test/` folder next to the code.
- Keep validation, text and request building in plain functions outside the component, as `timeConditionForm.ts` does, and test their edge cases there. Component tests then only need to show that the form is wired to them.
- Use the helpers in `src/test/`: `renderWithProviders`, `stubApi` (which replaces `fetch`, so the code in `src/requests/` runs too), and `chooseOption`, `setNumber` and `confirmDelete` for Mantine's controls. When a component needs a browser API that jsdom lacks, add it to `src/test/setup.ts`.
- jsdom does no layout, so check visual changes in a browser, at phone width too.
- Vitest does not check types. `npm run build` does, tests included.
