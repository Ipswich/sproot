import { Express } from "express";
import { Knex } from "knex";
import { Telemetry } from "../telemetry/Telemetry";
import * as winston from "winston";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";

/**
 * Stops the cron jobs and disposes every service registered on the app, then closes the database
 * and flushes telemetry.
 * Services that were never registered are skipped, so this also cleans up after a failed setup.
 */
export async function disposeAppAsync(app: Express): Promise<void> {
  const logger: winston.Logger | undefined = app.get(DI_KEYS.Logger);
  app.get(DI_KEYS.MdnsService)?.[Symbol.dispose]();
  await app.get(DI_KEYS.DatabaseUpdateCronJob)?.stop();
  await app.get(DI_KEYS.AutomationsCronJob)?.stop();
  await app.get(DI_KEYS.BackupCronJob)?.stop();
  await app.get(DI_KEYS.HistoryPurgeCronJob)?.stop();
  try {
    await app.get(DI_KEYS.CameraManager)?.[Symbol.asyncDispose]();
    await app.get(DI_KEYS.SensorList)?.[Symbol.asyncDispose]();
    // Disposing the output list turns the outputs off.
    await app.get(DI_KEYS.OutputList)?.[Symbol.asyncDispose]();
    app.get(DI_KEYS.SystemStatusMonitor)?.[Symbol.dispose]();
    app.get(DI_KEYS.NotificationActionManager)?.[Symbol.dispose]();
    app.get(DI_KEYS.LogHistoryService)?.[Symbol.dispose]();
    app.get(DI_KEYS.DebugLoggingService)?.[Symbol.dispose]();
  } catch (err) {
    logger?.error(err);
  } finally {
    await (app.get(DI_KEYS.KnexConnection) as Knex | undefined)?.destroy();
    await (app.get(DI_KEYS.Telemetry) as Telemetry | undefined)?.shutdown();
  }
}
