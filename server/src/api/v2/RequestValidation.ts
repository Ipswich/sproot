import * as OpenApiValidator from "express-openapi-validator";

const API_SPEC = "../api_spec/dist/openapi_v2.yaml";

const TYPE_DESCRIPTIONS: Record<string, string> = {
  string: "text",
  number: "a number",
  integer: "a whole number",
  boolean: "true or false",
  object: "an object",
  array: "a list",
  null: "null",
};

type ValidationError = { path: string; message: string; errorCode: string };

/**
 * Rejects requests that differ from the OpenAPI spec, and fills in the defaults of a body. Routes, methods,
 * query parameters and body fields that the spec does not have are let through, except query parameters of an
 * operation with `x-eov-allow-unknown-query-parameters: false`. Use it after the role check, so that a user who may
 * not use a route is told that first.
 */
export const validateRequest = OpenApiValidator.middleware({
  apiSpec: API_SPEC,
  validateRequests: { allErrors: true, allowUnknownQueryParameters: true, discriminator: true },
  validateResponses: false,
  // authenticateMiddleware checks sessions, and lets every request through while authentication is off.
  validateSecurity: false,
  fileUploader: false,
  ignoreUndocumented: true,
});

/** Formats the validator's error objects as strings, the type of every other error's details. */
export function formatErrorDetails(errors: unknown[] | undefined): unknown[] {
  const details = withoutNoise(errors ?? []).map((error) =>
    isValidationError(error) ? describe(error) : messageOf(error),
  );
  return [...new Set(details)];
}

/**
 * A field that can be null or have several shapes reports every alternative it does not match. This drops the null
 * alternative and the summary of all of them, unless nothing else says what is wrong.
 */
function withoutNoise(errors: unknown[]): unknown[] {
  const useful = errors.filter((error) => {
    if (!isValidationError(error)) {
      return true;
    }
    const keyword = keywordOf(error);
    return !["oneOf", "anyOf"].includes(keyword) && !isNullAlternative(error);
  });
  const nullable = new Set(
    errors
      .filter(isValidationError)
      .filter(isNullAlternative)
      .map(({ path }) => path),
  );
  const withoutNullType = useful.filter(
    (error) =>
      !isValidationError(error) ||
      !nullable.has(error.path) ||
      error.message !== "must be object" ||
      !useful.some(
        (other) =>
          isValidationError(other) && other.path === error.path && other.message !== error.message,
      ),
  );
  return withoutNullType.length > 0 ? withoutNullType : errors;
}

function isNullAlternative(error: ValidationError): boolean {
  return keywordOf(error) === "enum" && allowedValues(error) === "";
}

function describe(error: ValidationError): string {
  const field = fieldOf(error.path);
  const limit = /(-?\d+(?:\.\d+)?)/.exec(error.message)?.[1];
  switch (keywordOf(error)) {
    case "required":
      return `Missing required field: ${field}`;
    case "additionalProperties":
      return `Unknown field: ${field}`;
    case "type":
      return `${field || "Request body"} must be ${describeTypes(error.message)}`;
    case "enum":
      return `${field} must be one of ${allowedValues(error)}`;
    case "minimum":
      return `${field} must be at least ${limit}`;
    case "maximum":
      return `${field} must be at most ${limit}`;
    case "minLength":
      return limit === "1"
        ? `${field} must not be empty`
        : `${field} must be at least ${limit} characters`;
    case "maxLength":
      return `${field} must be at most ${limit} characters`;
    case "minItems":
      return `${field} must have at least ${limit} items`;
    case "maxItems":
      return `${field} must have at most ${limit} items`;
    case "pattern":
    case "format":
      return `${field} is not in the expected format`;
    default:
      return `${field || "Request body"} ${error.message}`;
  }
}

function describeTypes(message: string): string {
  return message
    .replace(/^must be /, "")
    .split(",")
    .map((type) => TYPE_DESCRIPTIONS[type] ?? type)
    .join(" or ");
}

/** The name of a field from its path in the request, such as `curve.points.0.level` for `/body/curve/points/0/level`. */
function fieldOf(path: string): string {
  return path.split("/").slice(2).join(".");
}

function allowedValues(error: ValidationError): string {
  return error.message.split("allowed values: ")[1]?.trim() ?? "";
}

function keywordOf(error: ValidationError): string {
  return error.errorCode.split(".")[0]!;
}

function isValidationError(error: unknown): error is ValidationError {
  return (
    typeof error === "object" &&
    error !== null &&
    "errorCode" in error &&
    "path" in error &&
    "message" in error
  );
}

function messageOf(error: unknown): unknown {
  return typeof error === "object" && error !== null && "message" in error
    ? String(error.message)
    : error;
}
