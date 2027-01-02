// Writes TypeScript types for the schemas and query parameters in the bundled API spec. With --check it writes
// nothing, and fails when the types are out of date.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { load as loadYaml } from "js-yaml";

const specPath = fileURLToPath(new URL("../../api_spec/dist/openapi_v2.yaml", import.meta.url));
const typesPath = fileURLToPath(new URL("../../common/src/api/v2/Schemas.ts", import.meta.url));
const redocly = path.join(
  path.dirname(createRequire(import.meta.url).resolve("@redocly/cli/package.json")),
  "bin/cli.js",
);

/**
 * A schema for the query parameters of each operation that has some, under the name in its `x-query-type`.
 * Operations with the same parameters can share a name.
 */
function querySchemas(paths, sharedParameters = {}) {
  const schemas = {};
  for (const [route, { parameters: routeParameters = [], ...operations }] of Object.entries(
    paths,
  )) {
    for (const [method, operation] of Object.entries(operations)) {
      const parameters = [...routeParameters, ...(operation.parameters ?? [])]
        .map((parameter) => sharedParameters[parameter.$ref?.split("/").at(-1)] ?? parameter)
        .filter((parameter) => parameter.in === "query");
      if (parameters.length === 0) {
        continue;
      }
      const name = operation["x-query-type"];
      if (!name) {
        throw new Error(
          `${method.toUpperCase()} ${route} has query parameters but no x-query-type.`,
        );
      }
      const schema = {
        type: "object",
        required: parameters.filter(({ required }) => required).map(({ name }) => name),
        properties: Object.fromEntries(parameters.map(({ name, schema }) => [name, schema])),
      };
      if (schemas[name] && !isDeepStrictEqual(schemas[name], schema)) {
        throw new Error(
          `The operations with x-query-type ${name} have different query parameters.`,
        );
      }
      schemas[name] = schema;
    }
  }
  return schemas;
}

/** Redocly also writes a client for the paths, which Sproot does not use, so it gets the schemas alone. */
function generateTypes() {
  const { openapi, components, paths } = loadYaml(readFileSync(specPath, "utf8"));
  const queries = querySchemas(paths, components.parameters);
  const duplicate = Object.keys(queries).find((name) => name in components.schemas);
  if (duplicate) {
    throw new Error(`The x-query-type ${duplicate} is also the name of a schema.`);
  }
  const folder = mkdtempSync(path.join(tmpdir(), "sproot-api-types-"));
  try {
    const schemasPath = path.join(folder, "openapi.json");
    writeFileSync(
      schemasPath,
      JSON.stringify({
        openapi,
        info: { title: "Sproot API schemas", version: "2" },
        paths: {},
        components: { schemas: { ...components.schemas, ...queries } },
      }),
    );
    execFileSync(
      process.execPath,
      [
        redocly,
        "generate-client",
        schemasPath,
        "--output",
        path.join(folder, "client.ts"),
        "--output-mode",
        "split",
      ],
      {
        env: {
          ...process.env,
          REDOCLY_TELEMETRY: "off",
          REDOCLY_SUPPRESS_UPDATE_NOTICE: "true",
        },
        stdio: "pipe",
      },
    );
    return readFileSync(path.join(folder, "client.schemas.ts"), "utf8");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const types = generateTypes();
if (!process.argv.includes("--check")) {
  writeFileSync(typesPath, types);
} else if (readFileSync(typesPath, "utf8") !== types) {
  console.error("Schemas.ts is out of date. Run `npm run generate:api-types` in server/.");
  process.exitCode = 1;
}
