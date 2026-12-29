import { Express } from "express";
import { Knex } from "knex";
import { Profiling } from "../telemetry/Profiling";
import { Telemetry } from "../telemetry/Telemetry";
import * as winston from "winston";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";

const disposals = new WeakMap<Express, Promise<void>>();

/**
 * Stops the cron jobs and disposes every service registered on the app, then closes the database
 * and flushes telemetry and profiles.
 * Services that were never registered are skipped, so this also cleans up after a failed setup.
 *
 * A second call for the same app returns the first call's promise, since one Ctrl+C can deliver SIGINT twice.
 */
export function disposeAppAsync(app: Express): Promise<void> {
  let disposal = disposals.get(app);
  if (!disposal) {
    disposal = disposeOnceAsync(app);
    disposals.set(app, disposal);
  }
  return disposal;
}

async function disposeOnceAsync(app: Express): Promise<void> {
  const logger: winston.Logger | undefined = app.get(DI_KEYS.Logger);
  app.get(DI_KEYS.MdnsService)?.[Symbol.dispose]();
  await app.get(DI_KEYS.DatabaseUpdateCronJob)?.stop();
  await app.get(DI_KEYS.AutomationsCronJob)?.stop();
  await app.get(DI_KEYS.PowerReadingsCronJob)?.stop();
  await app.get(DI_KEYS.BackupCronJob)?.stop();
  await app.get(DI_KEYS.HistoryPurgeCronJob)?.stop();
  await app.get(DI_KEYS.CameraMaintenanceCronJob)?.stop();
  await app.get(DI_KEYS.NotificationHistoryPurgeCronJob)?.stop();
  await app.get(DI_KEYS.NotificationDeliveryCronJob)?.stop();
  await app.get(DI_KEYS.NotificationHeartbeatCronJob)?.stop();
  try {
    await app.get(DI_KEYS.CameraManager)?.[Symbol.asyncDispose]();
    await app.get(DI_KEYS.SensorList)?.[Symbol.asyncDispose]();
    // Disposing the output list turns the outputs off.
    await app.get(DI_KEYS.OutputList)?.[Symbol.asyncDispose]();
    await app.get(DI_KEYS.ESP32Connections)?.[Symbol.asyncDispose]();
    app.get(DI_KEYS.SystemStatusMonitor)?.[Symbol.dispose]();
    app.get(DI_KEYS.EntityMonitor)?.[Symbol.dispose]();
    app.get(DI_KEYS.NotificationActionManager)?.[Symbol.dispose]();
    app.get(DI_KEYS.NotificationEpisodeTracker)?.[Symbol.dispose]();
    app.get(DI_KEYS.LogHistoryService)?.[Symbol.dispose]();
    app.get(DI_KEYS.DebugLoggingService)?.[Symbol.dispose]();
  } catch (err) {
    logger?.error(err);
  } finally {
    await (app.get(DI_KEYS.KnexConnection) as Knex | undefined)?.destroy();
    await (app.get(DI_KEYS.Telemetry) as Telemetry | undefined)?.shutdown();
    await (app.get(DI_KEYS.Profiling) as Profiling | undefined)?.stopAsync();
  }
}
