import { isDeepStrictEqual } from "node:util";

/**
 * A schema for the query parameters of each operation in the spec that has some, under the name in its
 * `x-query-type`. Operations with the same parameters can share a name. A parameter that they describe differently
 * then has no description.
 */
export function querySchemas({ paths, components = {} }) {
  const schemas = {};
  for (const [route, { parameters: routeParameters = [], ...operations }] of Object.entries(
    paths,
  )) {
    for (const [method, operation] of Object.entries(operations)) {
      const parameters = [...routeParameters, ...(operation.parameters ?? [])]
        .map((parameter) => components.parameters?.[parameter.$ref?.split("/").at(-1)] ?? parameter)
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
      if (Object.hasOwn(components.schemas ?? {}, name)) {
        throw new Error(`The x-query-type ${name} is also the name of a schema.`);
      }
      const schema = toSchema(parameters);
      schemas[name] = schemas[name] ? mergeSchemas(name, schemas[name], schema) : schema;
    }
  }
  return schemas;
}

function toSchema(parameters) {
  return {
    type: "object",
    required: parameters.filter(({ required }) => required).map(({ name }) => name),
    properties: Object.fromEntries(
      parameters.map(({ name, schema, description }) => [
        name,
        description ? { ...schema, description: description.trim() } : schema,
      ]),
    ),
  };
}

function mergeSchemas(name, first, second) {
  const undescribed = withoutDescriptions(first);
  if (!isDeepStrictEqual(undescribed, withoutDescriptions(second))) {
    throw new Error(`The operations with x-query-type ${name} have different query parameters.`);
  }
  const properties = Object.entries(first.properties).map(([parameter, schema]) => [
    parameter,
    schema.description === second.properties[parameter].description
      ? schema
      : undescribed.properties[parameter],
  ]);
  return { ...first, properties: Object.fromEntries(properties) };
}

function withoutDescriptions(schema) {
  const properties = Object.entries(schema.properties).map(
    ([name, { description: _description, ...property }]) => [name, property],
  );
  return { ...schema, properties: Object.fromEntries(properties) };
}
