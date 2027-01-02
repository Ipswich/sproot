import path from "node:path";
import { assert } from "chai";

type QuerySchemas = (spec: { paths: object; components?: object }) => Record<string, unknown>;

const LIMIT = { name: "limit", in: "query", schema: { type: "integer" } };
const ID = { name: "id", in: "path", required: true, schema: { type: "integer" } };

describe("querySchemas", () => {
  let querySchemas: QuerySchemas;

  before(async () => {
    ({ querySchemas } = (await import(path.resolve("scripts/querySchemas.mjs"))) as {
      querySchemas: QuerySchemas;
    });
  });

  const operation = (name: string | undefined, ...parameters: object[]) => ({
    get: { ...(name && { "x-query-type": name }), parameters },
  });

  it("has the query parameters of an operation, of its path and shared ones", () => {
    const schemas = querySchemas({
      paths: {
        "/a/{id}": {
          parameters: [ID, { ...LIMIT, description: "How many.\n" }],
          ...operation(
            "AQuery",
            { $ref: "#/components/parameters/From" },
            { name: "status", in: "query", schema: { $ref: "#/components/schemas/Status" } },
          ),
        },
        "/b/{id}": operation(undefined, ID),
      },
      components: {
        parameters: { From: { name: "from", in: "query", required: true, schema: {} } },
      },
    });

    assert.deepEqual(schemas, {
      AQuery: {
        type: "object",
        required: ["from"],
        properties: {
          limit: { type: "integer", description: "How many." },
          from: {},
          status: { $ref: "#/components/schemas/Status" },
        },
      },
    });
  });

  it("keeps only the descriptions that operations with a shared name agree on", () => {
    const describedAs = (description: string) =>
      operation(
        "AQuery",
        { ...LIMIT, description },
        { ...LIMIT, name: "offset", description: "Where to start." },
      );

    assert.deepEqual(
      querySchemas({ paths: { "/a": describedAs("One."), "/b": describedAs("Another.") } }),
      {
        AQuery: {
          type: "object",
          required: [],
          properties: {
            limit: { type: "integer" },
            offset: { type: "integer", description: "Where to start." },
          },
        },
      },
    );
  });

  it("refuses query parameters without a name for their type", () => {
    assert.throws(
      () => querySchemas({ paths: { "/a": operation(undefined, LIMIT) } }),
      "GET /a has query parameters but no x-query-type.",
    );
  });

  it("refuses a name shared by operations with different parameters", () => {
    for (const other of [
      { ...LIMIT, name: "offset" },
      { ...LIMIT, required: true },
      { ...LIMIT, schema: { type: "string" } },
    ]) {
      assert.throws(
        () =>
          querySchemas({
            paths: { "/a": operation("AQuery", LIMIT), "/b": operation("AQuery", other) },
          }),
        "The operations with x-query-type AQuery have different query parameters.",
      );
    }
  });

  it("refuses the name of a schema", () => {
    assert.throws(
      () =>
        querySchemas({
          paths: { "/a": operation("Output", LIMIT) },
          components: { schemas: { Output: {} } },
        }),
      "The x-query-type Output is also the name of a schema.",
    );
  });
});
