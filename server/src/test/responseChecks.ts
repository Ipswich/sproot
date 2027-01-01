import express, { Express, NextFunction, Request, Response } from "express";
import * as OpenApiValidator from "express-openapi-validator";

const API_SPEC = "../api_spec/dist/openapi_v2.yaml";

/** Where the validator keeps the operation that it checks a response against. */
const ROUTE_MATCH = Symbol.for("express-openapi-validator.routeMatch");

/**
 * Wraps the app so that every JSON response a test receives is compared with the OpenAPI spec.
 * Responses reach the test unchanged, and each distinct difference is added to `mismatches`.
 */
export function checkResponses(app: Express): { checkedApp: Express; mismatches: Set<string> } {
  const mismatches = new Set<string>();
  const checkedApp = express();
  checkedApp.use(
    OpenApiValidator.middleware({
      apiSpec: API_SPEC,
      validateRequests: false,
      validateSecurity: false,
      fileUploader: false,
      validateResponses: {
        onError: (error, _body, request) => {
          for (const { path, message } of error.errors) {
            const field = path.replace(/\/\d+(?=\/|$)/g, "/#");
            mismatches.add(`${request.method} ${routeOf(request)}: ${field} ${message}`);
          }
        },
      },
    }),
  );
  checkedApp.use(keepResponseSchema);
  checkedApp.use(app);
  return { checkedApp, mismatches };
}

/** The app's own request validator replaces what the response check stored on the request. */
function keepResponseSchema(request: Request, response: Response, next: NextFunction): void {
  const validated = request as Request & { openapi?: unknown; [ROUTE_MATCH]?: unknown };
  const operation = validated.openapi;
  const routeMatch = validated[ROUTE_MATCH];
  const checkedJson = response.json.bind(response);
  response.json = (body: unknown) => {
    validated.openapi = operation;
    validated[ROUTE_MATCH] = routeMatch;
    return checkedJson(body);
  };
  next();
}

function routeOf(request: Request): string {
  const { openapi } = request as { openapi?: { openApiRoute?: string } };
  return openapi?.openApiRoute ?? request.path;
}
