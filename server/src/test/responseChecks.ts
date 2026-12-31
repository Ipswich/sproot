import express, { Express } from "express";
import * as OpenApiValidator from "express-openapi-validator";

const API_SPEC = "../api_spec/dist/openapi_v2.yaml";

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
  checkedApp.use(app);
  return { checkedApp, mismatches };
}

function routeOf(request: express.Request): string {
  const { openapi } = request as { openapi?: { openApiRoute?: string } };
  return openapi?.openApiRoute ?? request.path;
}
