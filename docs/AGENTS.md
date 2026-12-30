# docs/AGENTS.md

The public documentation site, built with Docusaurus. The values and rules in the root `AGENTS.md` apply here.

- Write for someone growing plants with Sproot, not someone working on its code. Plans, specs and implementation notes never go here.
- API details belong in `api_spec/openapi_v2.yaml`, which the server serves at `/api/v2/docs`.
- Sidebars are generated from the folders. Order pages with `sidebar_position` frontmatter.
- `npm run build` is the check: it fails on broken links.
