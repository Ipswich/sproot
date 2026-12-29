import { CronJob } from "cron";
import winston from "winston";
import { OutputList } from "../outputs/list/OutputList";
import { SensorList } from "../sensors/list/SensorList";
import * as Constants from "@sproot/common/utility/Constants";
import { Backups } from "./Backups";
import { ISystemRepository } from "../database/repositories/system/ISystemRepository";
import { ISettingsRepository } from "../database/settings/ISettingsRepository";
import { SETTINGS } from "../database/settings/SettingsSchema";
import { AutomationService } from "../automation/AutomationService";
import { CameraManager } from "../camera/CameraManager";
import { HistoryPurgeService } from "../history/HistoryPurgeService";
import type { INotificationEpisodesRepository } from "../database/repositories/notifications/INotificationEpisodesRepository";
import type { INotificationDeliveriesRepository } from "../database/repositories/notifications/INotificationDeliveriesRepository";
import {
  purgeNotificationDeliveriesAsync,
  purgeNotificationEpisodesAsync,
} from "../notifications/NotificationHistoryRetention";
import { NotificationDeliveryWorker } from "../notifications/NotificationDeliveryWorker";
import { HeartbeatSender } from "../notifications/Heartbeat";
import { Outcome, recordCronRun, recordCronSkip, startDurationTimer } from "../telemetry/Metrics";
import { cronRunSpanName, recordSpanFailure, withRootSpanAsync } from "../telemetry/Spans";

export function createAutomationsCronJob(
  automationService: AutomationService,
  logger: winston.Logger,
) {
  const logFields = { "sproot.cron.job": "automations" };
  let running = false;
  return new CronJob(
    Constants.CRON.EVERY_SECOND,
    async function () {
      if (running) {
        logger.warn("Automation cron skipped: previous job still running.", logFields);
        recordCronSkip(logFields["sproot.cron.job"]);
        return;
      }
      running = true;
      const elapsedSeconds = startDurationTimer();
      let outcome: Outcome = "success";
      const profiler = logger.startTimer();
      try {
        await automationService.evaluateAllAutomationsAsync(new Date());
      } catch (e) {
        outcome = "failure";
        logger.error("Exception in automation loop", { ...logFields, err: e });
      } finally {
        profiler.done({ message: "Automation loop time", level: "debug", ...logFields });
        recordCronRun(logFields["sproot.cron.job"], elapsedSeconds(), outcome);
        running = false;
      }
    },
    () => {
      logger.warn("Automation cron stopped.", logFields);
    },
    true,
    null,
    null,
    null,
    null,
    null,
    true,
    (err) => logger.error("Automation cron error", { ...logFields, err }),
  );
}

export function createDatabaseUpdateCronJob(
  sensorList: SensorList,
  outputList: OutputList,
  logger: winston.Logger,
) {
  return createTracedCronJob(logger, {
    job: "database-update",
    label: "Database update",
    schedule: Constants.CRON.EVERY_MINUTE,
    runAsync: async () => {
      try {
        await sensorList.updateDataStoresAsync();
      } finally {
        await outputList.updateDataStoresAsync();
      }
    },
  });
}

/** Every 10 seconds, away from the readings write at second 0. */
const POWER_READINGS_SCHEDULE = "4/10 * * * * *";

export function createPowerReadingsCronJob(outputList: OutputList, logger: winston.Logger) {
  return createTracedCronJob(logger, {
    job: "power-readings",
    label: "Power readings",
    schedule: POWER_READINGS_SCHEDULE,
    runAsync: () => outputList.updatePowerAsync(),
  });
}

export function createBackupCronJob(
  systemRepository: ISystemRepository,
  settingsRepository: ISettingsRepository,
  logger: winston.Logger,
) {
  const logFields = { "sproot.cron.job": "backup" };
  let running = false;
  return new CronJob(
    Constants.CRON.DAILY_AT_MIDNIGHT,
    async function () {
      if (running) {
        logger.warn("Backup cron skipped: previous job still running.", logFields);
        recordCronSkip(logFields["sproot.cron.job"]);
        return;
      }
      running = true;
      const elapsedSeconds = startDurationTimer();
      let outcome: Outcome = "success";
      const profiler = logger.startTimer();
      await withRootSpanAsync(
        cronRunSpanName(logFields["sproot.cron.job"]),
        { attributes: logFields },
        async (span) => {
          try {
            logger.info("Starting scheduled backup...");
            await Backups.createAsync(systemRepository, logger);
            const retentionSetting = await settingsRepository.getAsync(
              SETTINGS.system.backup_retention,
            );
            await Backups.runRetentionPolicyAsync(
              logger,
              Constants.BACKUP_DIRECTORY,
              retentionSetting,
            );
          } catch (e) {
            outcome = "failure";
            recordSpanFailure(span, e);
            logger.error("Exception in backup loop", { ...logFields, err: e });
          } finally {
            profiler.done({ message: "Backup loop time", level: "debug", ...logFields });
            recordCronRun(logFields["sproot.cron.job"], elapsedSeconds(), outcome);
            running = false;
          }
        },
      );
    },
    () => {
      logger.warn("Backup cron stopped.", logFields);
    },
    true,
    null,
    null,
    null,
    null,
    null,
    true,
    (err) => logger.error("Backup cron error", { ...logFields, err }),
  );
}

/** Second 15 of every minute, away from the readings write at second 0. */
const HISTORY_PURGE_SCHEDULE = "15 * * * * *";

export function createCameraMaintenanceCronJob(
  cameraManager: CameraManager,
  logger: winston.Logger,
) {
  return createTracedCronJob(logger, {
    job: "camera-maintenance",
    label: "Camera maintenance",
    schedule: Constants.CRON.EVERY_HOUR,
    runAsync: () => cameraManager.runScheduledMaintenanceAsync(),
  });
}

export function createHistoryPurgeCronJob(
  historyPurgeService: HistoryPurgeService,
  logger: winston.Logger,
) {
  return createTracedCronJob(logger, {
    job: "history-purge",
    label: "History purge",
    schedule: HISTORY_PURGE_SCHEDULE,
    runAsync: () => historyPurgeService.purgeAsync(),
  });
}

/** Once an hour, at minute 7 and second 45, away from the other jobs. */
const NOTIFICATION_HISTORY_PURGE_SCHEDULE = "45 7 * * * *";

export function createNotificationHistoryPurgeCronJob(
  episodes: INotificationEpisodesRepository,
  deliveries: INotificationDeliveriesRepository,
  settingsRepository: ISettingsRepository,
  logger: winston.Logger,
) {
  return createTracedCronJob(logger, {
    job: "notification-history-purge",
    label: "Notification history purge",
    schedule: NOTIFICATION_HISTORY_PURGE_SCHEDULE,
    runAsync: async () => {
      await purgeNotificationEpisodesAsync(episodes, settingsRepository, logger);
      await purgeNotificationDeliveriesAsync(deliveries, logger);
    },
  });
}

/** Every 5 seconds, at seconds 2, 7, 12 and so on, away from the readings write at second 0. */
const NOTIFICATION_DELIVERY_SCHEDULE = "2/5 * * * * *";

export function createNotificationDeliveryCronJob(
  worker: NotificationDeliveryWorker,
  logger: winston.Logger,
) {
  return createTracedCronJob(logger, {
    job: "notification-delivery",
    label: "Notification delivery",
    schedule: NOTIFICATION_DELIVERY_SCHEDULE,
    runAsync: () => worker.runAsync(),
    warnOnSkip: false,
  });
}

/** Every minute, at second 30. */
const NOTIFICATION_HEARTBEAT_SCHEDULE = "30 * * * * *";

export function createNotificationHeartbeatCronJob(
  sender: HeartbeatSender,
  logger: winston.Logger,
) {
  return createTracedCronJob(logger, {
    job: "notification-heartbeat",
    label: "Notification heartbeat",
    schedule: NOTIFICATION_HEARTBEAT_SCHEDULE,
    runAsync: () => sender.runAsync(),
    warnOnSkip: false,
  });
}

/** One run at a time, each as the root span of its own trace, with its outcome recorded as a metric. */
function createTracedCronJob(
  logger: winston.Logger,
  options: {
    /** The `sproot.cron.job` attribute, such as "history-purge". */
    job: string;
    /** The job's name in log messages, such as "History purge". */
    label: string;
    schedule: string;
    runAsync: () => Promise<unknown>;
    /** Whether a run skipped because the previous one is still going logs a warning. */
    warnOnSkip?: boolean;
  },
) {
  const { job, label, schedule, runAsync, warnOnSkip = true } = options;
  const logFields = { "sproot.cron.job": job };
  let running = false;
  return new CronJob(
    schedule,
    async function () {
      if (running) {
        if (warnOnSkip) {
          logger.warn(`${label} cron skipped: previous job still running.`, logFields);
        }
        recordCronSkip(job);
        return;
      }
      running = true;
      const elapsedSeconds = startDurationTimer();
      let outcome: Outcome = "success";
      await withRootSpanAsync(cronRunSpanName(job), { attributes: logFields }, async (span) => {
        try {
          await runAsync();
        } catch (e) {
          outcome = "failure";
          recordSpanFailure(span, e);
          logger.error(`Exception in ${label.toLowerCase()} loop`, { ...logFields, err: e });
        } finally {
          recordCronRun(job, elapsedSeconds(), outcome);
          running = false;
        }
      });
    },
    () => {
      logger.warn(`${label} cron stopped.`, logFields);
    },
    true,
    null,
    null,
    null,
    null,
    null,
    null,
    (err) => logger.error(`${label} cron error`, { ...logFields, err }),
  );
}
