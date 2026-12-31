import { readFileSync } from "node:fs";
import { Express, Request, Response, NextFunction } from "express";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";
import { redactSensitiveFields } from "../../utils/redactSensitiveFields";
import swaggerUi, { JsonObject } from "swagger-ui-express";
import { load as loadYaml } from "js-yaml";

import addDefaultProperties, {
  createDefaultProperties,
  REQUEST_ID_HEADER,
} from "./middleware/DefaultResponseProperties";
import { authenticateMiddleware } from "./middleware/Authenticate";
import { rejectOtherOrigins } from "./middleware/RejectOtherOrigins";
import { requireRoles } from "./middleware/RequireRole";
import { formatErrorDetails, validateRequest } from "./RequestValidation";
import authenticationRouter from "./authentication/AuthenticationRouter";
import pingRouter from "./ping/PingRouter";
import systemRouter from "./system/SystemRouter";
import sensorsRouter from "./sensors/SensorsRouter";
import outputsRouter from "./outputs/OutputsRouter";
import automationsRouter from "./automations/AutomationsRouter";
import outputActionsRouter from "./automations/OutputActionRouter";
import notificationsRouter from "./automations/NotificationActionRouter";
import cameraRouter from "./camera/CameraRouter";
import subcontrollersRouter from "./subcontrollers/SubcontrollersRouter";
import deviceZoneRouter from "./devicezones/DeviceZoneRouter";
import journalRouter from "./journals/JournalRouter";
import entryRouter from "./journals/EntriesRouter";
import usersRouter from "./users/UsersRouter";
import tagRouter from "./tags/TagRouter";
import settingsRouter from "./settings/SettingsRouter";
import notificationDestinationRouter from "./notifications/NotificationDestinationRouter";
import notificationStatusRouter from "./notifications/NotificationStatusRouter";
import notificationEpisodeRouter from "./notifications/NotificationEpisodeRouter";
import notificationDeliveryRouter from "./notifications/NotificationDeliveryRouter";

const spec_path = "../api_spec/dist/openapi_v2.yaml";

const openapi_v2_doc = loadYaml(readFileSync(spec_path, "utf8")) as JsonObject;
const swaggerUiOptions = {
  swaggerOptions: {
    defaultModelsExpandDepth: -1,
    showExtensions: true,
    // Runs in the browser, so it cannot use anything from this file.
    requestInterceptor: (request: { headers: Record<string, string> }) => {
      request.headers["X-Sproot-Request"] = "1";
      return request;
    },
  },
};
function ApiRootV2(app: Express) {
  const logger = app.get(DI_KEYS.Logger);

  app.use(
    "/api/v2/docs",
    swaggerUi.serveFiles(openapi_v2_doc, swaggerUiOptions),
    swaggerUi.setup(openapi_v2_doc),
  );

  app.use("/api/v2/", addDefaultProperties);
  app.use("/api/v2/", rejectOtherOrigins);
  app.use("/api/v2/ping", pingRouter);
  app.use("/api/v2/authenticate", validateRequest, authenticationRouter);

  // Every route registered below this line needs a session. Routers narrow single routes further.
  app.use("/api/v2", authenticateMiddleware);
  const adminsWrite = [requireRoles({ read: "viewer", write: "admin" }), ...validateRequest];
  const operatorsWrite = [requireRoles({ read: "viewer", write: "operator" }), ...validateRequest];
  app.use("/api/v2/users", usersRouter);
  app.use("/api/v2/system", adminsWrite, systemRouter);
  app.use("/api/v2/sensors", adminsWrite, sensorsRouter);
  app.use("/api/v2/outputs", operatorsWrite, outputsRouter);
  app.use("/api/v2/automations", operatorsWrite, automationsRouter);
  app.use("/api/v2/output-actions", operatorsWrite, outputActionsRouter);
  app.use("/api/v2/notification-actions", operatorsWrite, notificationsRouter);
  app.use("/api/v2/camera", operatorsWrite, cameraRouter);
  app.use("/api/v2/subcontrollers", adminsWrite, subcontrollersRouter);
  app.use("/api/v2/device-zones", adminsWrite, deviceZoneRouter);
  app.use("/api/v2/journals", operatorsWrite, journalRouter);
  app.use("/api/v2/entries", operatorsWrite, entryRouter);
  app.use("/api/v2/tags", operatorsWrite, tagRouter);
  app.use("/api/v2/settings", adminsWrite, settingsRouter);
  app.use("/api/v2/notification-destinations", adminsWrite, notificationDestinationRouter);
  app.use("/api/v2/notification-status", adminsWrite, notificationStatusRouter);
  app.use("/api/v2/notification-episodes", adminsWrite, notificationEpisodeRouter);
  app.use("/api/v2/notification-deliveries", adminsWrite, notificationDeliveryRouter);

  app.use(function apiErrorHandler(
    err: { status?: number; name?: string; errors?: unknown[] },
    req: Request,
    res: Response,
    _next: NextFunction,
  ) {
    const defaultProperties = res.locals["defaultProperties"] ?? createDefaultProperties();
    const statusCode = err.status ?? 500;
    const errorResponse = {
      statusCode,
      error: {
        ...(statusCode >= 500
          ? {
              request: {
                method: req.method,
                url: req.originalUrl,
                body: req.body,
                query: req.query,
              },
            }
          : {}),
        name: err.name ?? "Internal Server Error",
        url: req.originalUrl,
        details: formatErrorDetails(err.errors),
      },
      ...defaultProperties,
    };

    if (errorResponse.statusCode >= 500) {
      logger.error("Internal server error", {
        ...(err instanceof Error ? { err } : {}),
        "sproot.http.request.method": req.method,
        "sproot.http.request.url": req.originalUrl,
        "sproot.http.request.body": redactSensitiveFields(req.body),
        "sproot.http.request.query": redactSensitiveFields(req.query),
        "sproot.http.response.status_code": errorResponse.statusCode,
        "sproot.http.request.id": defaultProperties.requestId,
        "sproot.error.name": errorResponse.error.name,
        "sproot.error.details": errorResponse.error.details,
      });
    }

    res.setHeader(REQUEST_ID_HEADER, defaultProperties.requestId);
    res.status(statusCode).json(errorResponse);
  });
}

export default ApiRootV2;
