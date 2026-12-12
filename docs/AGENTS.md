# docs/AGENTS.md

The Docusaurus site for end users, served at `/docs` by the gateway image. See the root `AGENTS.md` for repository rules.

## Rules

- This site is public, end-user documentation only. Plans, specs and implementation notes go in `.plans/` at the repository root, never here.
- Content is in `docs/getting-started/` and `docs/how-to/`. The sidebars are generated from those folders, so a new page appears without editing `sidebars.ts`; order pages with `sidebar_position` frontmatter.
- Describe the product from a user's point of view. API details belong in `api_spec/openapi_v2.yaml`, which the server serves at `/api/v2/docs`.

## Checking changes

- `npm run build` is the check: it fails on broken links (`onBrokenLinks: "throw"`).
- `npm run typecheck` checks the site's TypeScript config files.
- `npm start` runs a local dev server with live reload.
