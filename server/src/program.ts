import { configDotenv } from "dotenv";
// Runs before the imports below because some of them read process.env as they load. dotenv keeps
// the first file that defines a key, so a local .env overrides the committed template.
configDotenv({ path: [".env", ".env.development"] });
import { startTelemetry } from "./telemetry/Telemetry";
// Starts before the imports below so instrumentation can patch modules as they are first required.
const telemetry = startTelemetry();
import { StartupTrace } from "./telemetry/Startup";
import { epochMilliseconds } from "./telemetry/Spans";
const telemetryStartedAt = epochMilliseconds();
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Express } from "express";
import { Knex } from "knex";
import * as winston from "winston";

import * as Constants from "@sproot/common/utility/Constants";
import type { IJournalRepository } from "./database/repositories/journals/IJournalRepository";
import { SprootDB } from "./database/SprootDB";
import { readAuthenticationConfig } from "./authentication/AuthenticationConfig";
import { AuthenticationService } from "./authentication/AuthenticationService";
import { UserService } from "./authentication/UserService";
import { LoginRateLimiter } from "./authentication/LoginRateLimiter";
import { SensorList } from "./sensors/list/SensorList";
import { OutputList } from "./outputs/list/OutputList";
import { DI_KEYS } from "./utils/DependencyInjectionConstants";
import { startProfilingAsync } from "./telemetry/Profiling";
import setupLogger from "./logger";
import ApiRootV2 from "./api/v2/ApiRootV2";
import { REQUEST_ID_HEADER } from "./api/v2/middleware/DefaultResponseProperties";
import { AutomationService } from "./automation/AutomationService";

import { CameraManager } from "./camera/CameraManager";
import { JournalService } from "./journals/JournalService";
import { EntityMonitor } from "./system/EntityMonitor";
import { SystemStatusMonitor } from "./system/StatusMonitor";
import { getKnexConnectionAsync } from "./database/KnexUtilities";
import {
  createDatabaseUpdateCronJob,
  createAutomationsCronJob,
  createBackupCronJob,
  createHistoryPurgeCronJob,
  createCameraMaintenanceCronJob,
  createNotificationDeliveryCronJob,
  createNotificationHeartbeatCronJob,
  createNotificationHistoryPurgeCronJob,
} from "./system/CronJobs";
import { MdnsService } from "./system/MdnsService";
import { ESP32ConnectionRegistry } from "./esp32/ESP32ConnectionRegistry";
import { NotificationActionManager } from "./automation/notifications/NotificationActionManager";
import { NotificationEpisodeTracker } from "./automation/notifications/NotificationEpisodeTracker";
import { NotificationDispatcher } from "./notifications/NotificationDispatcher";
import {
  createTemplateLookup,
  NotificationMessageRenderer,
} from "./automation/notifications/NotificationMessageRenderer";
import { NotificationDeliveryWorker } from "./notifications/NotificationDeliveryWorker";
import { MemoryEventBus } from "./eventbus/MemoryEventBus";
import { LogHistoryService } from "./system/LogHistoryService";
import { SettingsService } from "./settings/SettingsService";
import { RetentionService } from "./retention/RetentionService";
import { HistoryPurgeService } from "./history/HistoryPurgeService";
import { addLogStreamingTransport, DebugLoggingController } from "./logger";
import { TimeExpressionResolver } from "./automation/conditions/TimeExpressionResolver";
import { DebugLoggingService } from "./system/DebugLoggingService";
import { disposeAppAsync } from "./system/AppDisposal";
import { AppriseClient } from "./notifications/AppriseClient";
import { SETTINGS } from "./database/settings/SettingsSchema";
import { HeartbeatSender } from "./notifications/Heartbeat";
import { SlidingWindowRateLimiter } from "./notifications/SlidingWindowRateLimiter";

/** Builds the app, recording each step on `startup`. The caller ends `startup` once it listens. */
export default async function setupAsync(
  startup: StartupTrace = new StartupTrace(),
): Promise<Express> {
  startup.recordStep("telemetry", performance.timeOrigin, telemetryStartedAt);
  startup.recordStep("modules", telemetryStartedAt);
  const app = express();
  const { logger, debugLoggingController } = setupLogger(app);
  const profiler = logger.startTimer();
  logger.info("Initializing sproot app. . .");
  app.set(DI_KEYS.Logger, logger);
  if (telemetry) {
    app.set(DI_KEYS.Telemetry, telemetry);
    logger.info(`Exporting telemetry to ${process.env["OTEL_EXPORTER_OTLP_ENDPOINT"]}`);
  }

  try {
    const profilingResult = await startup.stepAsync("profiling", () => startProfilingAsync());
    if (profilingResult && "profiling" in profilingResult) {
      app.set(DI_KEYS.Profiling, profilingResult.profiling);
      logger.info(`Sending profiles to ${profilingResult.profiling.serverAddress}`);
    } else if (profilingResult) {
      logger.error("Could not start profiling", { err: profilingResult.error });
    }
    const knexConnection = await getKnexConnectionAsync({ startup });
    app.set(DI_KEYS.KnexConnection, knexConnection);

    await initializeServicesAsync(app, knexConnection, logger, debugLoggingController, startup);
  } catch (error) {
    startup.fail(error);
    await disposeAppAsync(app);
    throw error;
  }

  profiler.done({
    message: "Sproot server initialization time",
    level: "debug",
  });

  return app;
}

async function initializeServicesAsync(
  app: Express,
  knexConnection: Knex,
  logger: winston.Logger,
  debugLoggingController: DebugLoggingController,
  startup: StartupTrace,
): Promise<void> {
  const sprootDB = new SprootDB(knexConnection);
  app.set(DI_KEYS.SprootDB, sprootDB);

  const authenticationService = new AuthenticationService(
    sprootDB.users,
    sprootDB.userSessions,
    readAuthenticationConfig(process.env),
    logger,
  );
  app.set(DI_KEYS.AuthenticationService, authenticationService);
  app.set(DI_KEYS.UserService, new UserService(sprootDB));
  app.set(
    DI_KEYS.LoginRateLimiter,
    new LoginRateLimiter(Constants.LOGIN_ATTEMPT_LIMIT, Constants.LOGIN_ATTEMPT_WINDOW_MS),
  );
  logger.info(`Authentication is ${authenticationService.enabled ? "enabled" : "disabled"}`);
  await startup.stepAsync("default user", () =>
    authenticationService.createDefaultUserAsync({
      username: process.env["DEFAULT_USER"],
      password: process.env["DEFAULT_USER_PASSWORD"],
      email: process.env["DEFAULT_USER_EMAIL"],
    }),
  );

  const eventBus = new MemoryEventBus(logger);
  app.set(DI_KEYS.EventBus, eventBus);

  const logHistoryService = new LogHistoryService(undefined, eventBus);
  app.set(DI_KEYS.LogHistoryService, logHistoryService);
  addLogStreamingTransport(logger, eventBus);

  const mdnsService = new MdnsService(logger);
  app.set(DI_KEYS.MdnsService, mdnsService);

  const esp32Connections = await startup.stepAsync("esp32 registry", () =>
    new ESP32ConnectionRegistry(
      sprootDB.subcontrollers,
      (hostName) => mdnsService.getIPAddressByHostName(hostName),
      logger,
    ).initializeAsync(),
  );
  app.set(DI_KEYS.ESP32Connections, esp32Connections);

  const journalService = new JournalService(sprootDB.journals as IJournalRepository);
  app.set(DI_KEYS.JournalService, journalService);

  const retentionService = new RetentionService(sprootDB.settings, sprootDB.retention, logger);
  app.set(DI_KEYS.RetentionService, retentionService);

  const settingsService = new SettingsService(sprootDB, retentionService, eventBus);
  app.set(DI_KEYS.SettingsService, settingsService);

  const timeExpressionResolver = await startup.stepAsync("settings", async () => {
    await settingsService.syncDefaultsAsync();
    const debugLoggingService = await DebugLoggingService.createInstanceAsync(
      sprootDB.settings,
      eventBus,
      debugLoggingController,
      logger,
    );
    app.set(DI_KEYS.DebugLoggingService, debugLoggingService);

    return TimeExpressionResolver.createInstanceAsync(sprootDB.settings, eventBus);
  });

  logger.info("Creating sensor and output lists. . .");
  const sensorList = await startup.stepAsync("sensors", () =>
    SensorList.createInstanceAsync(
      eventBus,
      sprootDB.sensors,
      sprootDB.subcontrollers,
      esp32Connections,
      Constants.MAX_CACHE_SIZE,
      Constants.INITIAL_CACHE_LOOKBACK,
      Constants.CACHE_BUCKET_MINUTES,
      logger,
    ),
  );
  app.set(DI_KEYS.SensorList, sensorList);
  const outputList = await startup.stepAsync("outputs", () =>
    OutputList.createInstanceAsync(
      eventBus,
      sprootDB.outputs,
      sprootDB.automations.actions.output,
      sprootDB.subcontrollers,
      esp32Connections,
      Constants.MAX_CACHE_SIZE,
      Constants.INITIAL_CACHE_LOOKBACK,
      Constants.CACHE_BUCKET_MINUTES,
      logger,
    ),
  );
  app.set(DI_KEYS.OutputList, outputList);

  const automationService = await startup.stepAsync("automations", async () => {
    const service = await AutomationService.createInstanceAsync(
      sprootDB.automations,
      eventBus,
      sensorList,
      outputList,
      timeExpressionResolver,
      logger,
    );
    app.set(DI_KEYS.AutomationService, service);

    const notificationMessageRenderer = new NotificationMessageRenderer(
      createTemplateLookup(sensorList, outputList),
      async () =>
        (await sprootDB.settings.getAsync(SETTINGS.notifications.temperature_unit)) === "fahrenheit"
          ? "fahrenheit"
          : "celsius",
    );
    app.set(DI_KEYS.NotificationMessageRenderer, notificationMessageRenderer);

    const notificationEpisodeTracker = await NotificationEpisodeTracker.createInstanceAsync(
      sprootDB,
      eventBus,
      new NotificationDispatcher(
        () => app.get(DI_KEYS.AppriseClient) != null,
        notificationMessageRenderer,
      ),
      logger,
    );
    app.set(DI_KEYS.NotificationEpisodeTracker, notificationEpisodeTracker);

    const notificationActionManager = await NotificationActionManager.createInstanceAsync(
      sprootDB.automations.actions.notification,
      eventBus,
      logger,
      (actionId) => notificationEpisodeTracker.openEpisodeFor(actionId),
      notificationMessageRenderer,
    );
    app.set(DI_KEYS.NotificationActionManager, notificationActionManager);
    return service;
  });

  logger.info("Creating camera manager. . .");
  const cameraManager = await startup.stepAsync("camera", () =>
    CameraManager.createInstanceAsync(eventBus, sprootDB.camera, timeExpressionResolver, logger),
  );
  app.set(DI_KEYS.CameraManager, cameraManager);

  const systemStatusMonitor = new SystemStatusMonitor(
    cameraManager,
    sprootDB.system,
    knexConnection,
  );
  app.set(DI_KEYS.SystemStatusMonitor, systemStatusMonitor);
  app.set(DI_KEYS.EntityMonitor, new EntityMonitor(sprootDB, automationService));

  const automationsCronJob = createAutomationsCronJob(automationService, logger);
  app.set(DI_KEYS.AutomationsCronJob, automationsCronJob);

  const updateDatabaseCronJob = createDatabaseUpdateCronJob(sensorList, outputList, logger);
  app.set(DI_KEYS.DatabaseUpdateCronJob, updateDatabaseCronJob);

  const backupCronJob = createBackupCronJob(sprootDB.system, sprootDB.settings, logger);
  app.set(DI_KEYS.BackupCronJob, backupCronJob);

  const appriseClient = AppriseClient.fromEnvironment();
  if (appriseClient != null) {
    app.set(DI_KEYS.AppriseClient, appriseClient);
    app.set(
      DI_KEYS.NotificationDeliveryCronJob,
      createNotificationDeliveryCronJob(
        new NotificationDeliveryWorker(sprootDB, appriseClient, logger),
        logger,
      ),
    );
  }
  app.set(
    DI_KEYS.NotificationTestSendLimiter,
    new SlidingWindowRateLimiter(
      Constants.NOTIFICATION_TEST_SEND_LIMIT,
      Constants.NOTIFICATION_TEST_SEND_WINDOW_MS,
    ),
  );

  const historyPurgeCronJob = createHistoryPurgeCronJob(
    new HistoryPurgeService(sprootDB.historyPurge, logger),
    logger,
  );
  app.set(DI_KEYS.HistoryPurgeCronJob, historyPurgeCronJob);

  app.set(DI_KEYS.CameraMaintenanceCronJob, createCameraMaintenanceCronJob(cameraManager, logger));

  app.set(
    DI_KEYS.NotificationHistoryPurgeCronJob,
    createNotificationHistoryPurgeCronJob(
      sprootDB.notificationEpisodes,
      sprootDB.notificationDeliveries,
      sprootDB.settings,
      logger,
    ),
  );

  app.set(
    DI_KEYS.NotificationHeartbeatCronJob,
    createNotificationHeartbeatCronJob(
      new HeartbeatSender(
        sprootDB.settings,
        () =>
          (app.get(DI_KEYS.AutomationService) as AutomationService | undefined)?.lastEvaluatedAt ??
          null,
        logger,
      ),
      logger,
    ),
  );

  registerHttpHandlers(app);

  await startup.stepAsync("retention", () => retentionService.reconcileAllAsync());
}

/** Adds the middleware and routes. They read their services from the app when a request arrives. */
export function registerHttpHandlers(app: Express): void {
  // The gateway runs on the same host and reports the client's address and protocol.
  app.set("trust proxy", "loopback");
  app.use(cors({ exposedHeaders: [REQUEST_ID_HEADER] }));
  app.use(cookieParser());
  app.use(express.json());
  ApiRootV2(app);
}

export async function gracefulHaltAsync(
  server: import("http").Server,
  app: Express,
  afterHalt?: () => Promise<void>,
) {
  const logger = app.get(DI_KEYS.Logger);
  logger.info("Shutting down...");
  server.closeAllConnections();
  server.close(async () => {
    await disposeAppAsync(app);
    if (afterHalt) {
      await afterHalt();
    }
    // Give everything a hot sec to finish whatever it's up to - call backs really mess with just calling process.exit.
    setTimeout(() => {
      logger.info("Done! See you next time!");
      process.exit(0);
    }, 250);
  });
}
