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
  const logFields = { "sproot.cron.job": "database-update" };
  let running = false;
  return new CronJob(
    Constants.CRON.EVERY_MINUTE,
    async function () {
      if (running) {
        logger.warn("Database update cron skipped: previous job still running.", logFields);
        recordCronSkip(logFields["sproot.cron.job"]);
        return;
      }
      running = true;
      const elapsedSeconds = startDurationTimer();
      let outcome: Outcome = "success";
      await withRootSpanAsync(
        cronRunSpanName(logFields["sproot.cron.job"]),
        { attributes: logFields },
        async (span) => {
          try {
            await sensorList.updateDataStoresAsync();
            await outputList.updateDataStoresAsync();
          } catch (e) {
            outcome = "failure";
            recordSpanFailure(span, e);
            logger.error("Exception in database update loop", { ...logFields, err: e });
          } finally {
            recordCronRun(logFields["sproot.cron.job"], elapsedSeconds(), outcome);
            running = false;
          }
        },
      );
    },
    () => {
      logger.warn("Database update cron stopped.", logFields);
    },
    true,
    null,
    null,
    null,
    null,
    null,
    null,
    (err) => logger.error("State update cron error", { ...logFields, err }),
  );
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

export function createHistoryPurgeCronJob(
  historyPurgeService: HistoryPurgeService,
  logger: winston.Logger,
) {
  const logFields = { "sproot.cron.job": "history-purge" };
  let running = false;
  return new CronJob(
    HISTORY_PURGE_SCHEDULE,
    async function () {
      if (running) {
        logger.warn("History purge cron skipped: previous job still running.", logFields);
        recordCronSkip(logFields["sproot.cron.job"]);
        return;
      }
      running = true;
      const elapsedSeconds = startDurationTimer();
      let outcome: Outcome = "success";
      await withRootSpanAsync(
        cronRunSpanName(logFields["sproot.cron.job"]),
        { attributes: logFields },
        async (span) => {
          try {
            await historyPurgeService.purgeAsync();
          } catch (e) {
            outcome = "failure";
            recordSpanFailure(span, e);
            logger.error("Exception in history purge loop", { ...logFields, err: e });
          } finally {
            recordCronRun(logFields["sproot.cron.job"], elapsedSeconds(), outcome);
            running = false;
          }
        },
      );
    },
    () => {
      logger.warn("History purge cron stopped.", logFields);
    },
    true,
    null,
    null,
    null,
    null,
    null,
    null,
    (err) => logger.error("History purge cron error", { ...logFields, err }),
  );
}

/** Once an hour, at minute 7 and second 45, away from the other jobs. */
const NOTIFICATION_HISTORY_PURGE_SCHEDULE = "45 7 * * * *";

export function createNotificationHistoryPurgeCronJob(
  episodes: INotificationEpisodesRepository,
  deliveries: INotificationDeliveriesRepository,
  settingsRepository: ISettingsRepository,
  logger: winston.Logger,
) {
  const logFields = { "sproot.cron.job": "notification-history-purge" };
  let running = false;
  return new CronJob(
    NOTIFICATION_HISTORY_PURGE_SCHEDULE,
    async function () {
      if (running) {
        logger.warn(
          "Notification history purge cron skipped: previous job still running.",
          logFields,
        );
        recordCronSkip(logFields["sproot.cron.job"]);
        return;
      }
      running = true;
      const elapsedSeconds = startDurationTimer();
      let outcome: Outcome = "success";
      await withRootSpanAsync(
        cronRunSpanName(logFields["sproot.cron.job"]),
        { attributes: logFields },
        async (span) => {
          try {
            await purgeNotificationEpisodesAsync(episodes, settingsRepository, logger);
            await purgeNotificationDeliveriesAsync(deliveries, logger);
          } catch (e) {
            outcome = "failure";
            recordSpanFailure(span, e);
            logger.error("Exception in notification history purge", { ...logFields, err: e });
          } finally {
            recordCronRun(logFields["sproot.cron.job"], elapsedSeconds(), outcome);
            running = false;
          }
        },
      );
    },
    () => {
      logger.warn("Notification history purge cron stopped.", logFields);
    },
    true,
    null,
    null,
    null,
    null,
    null,
    null,
    (err) => logger.error("Notification history purge cron error", { ...logFields, err }),
  );
}

/** Every 5 seconds, at seconds 2, 7, 12 and so on, away from the readings write at second 0. */
const NOTIFICATION_DELIVERY_SCHEDULE = "2/5 * * * * *";

export function createNotificationDeliveryCronJob(
  worker: NotificationDeliveryWorker,
  logger: winston.Logger,
) {
  const logFields = { "sproot.cron.job": "notification-delivery" };
  let running = false;
  return new CronJob(
    NOTIFICATION_DELIVERY_SCHEDULE,
    async function () {
      if (running) {
        recordCronSkip(logFields["sproot.cron.job"]);
        return;
      }
      running = true;
      const elapsedSeconds = startDurationTimer();
      let outcome: Outcome = "success";
      await withRootSpanAsync(
        cronRunSpanName(logFields["sproot.cron.job"]),
        { attributes: logFields },
        async (span) => {
          try {
            await worker.runAsync();
          } catch (e) {
            outcome = "failure";
            recordSpanFailure(span, e);
            logger.error("Exception in notification delivery", { ...logFields, err: e });
          } finally {
            recordCronRun(logFields["sproot.cron.job"], elapsedSeconds(), outcome);
            running = false;
          }
        },
      );
    },
    () => {
      logger.warn("Notification delivery cron stopped.", logFields);
    },
    true,
    null,
    null,
    null,
    null,
    null,
    null,
    (err) => logger.error("Notification delivery cron error", { ...logFields, err }),
  );
}

/** Every minute, at second 30. */
const NOTIFICATION_HEARTBEAT_SCHEDULE = "30 * * * * *";

export function createNotificationHeartbeatCronJob(
  sender: HeartbeatSender,
  logger: winston.Logger,
) {
  const logFields = { "sproot.cron.job": "notification-heartbeat" };
  let running = false;
  return new CronJob(
    NOTIFICATION_HEARTBEAT_SCHEDULE,
    async function () {
      if (running) {
        recordCronSkip(logFields["sproot.cron.job"]);
        return;
      }
      running = true;
      const elapsedSeconds = startDurationTimer();
      let outcome: Outcome = "success";
      await withRootSpanAsync(
        cronRunSpanName(logFields["sproot.cron.job"]),
        { attributes: logFields },
        async (span) => {
          try {
            await sender.runAsync();
          } catch (e) {
            outcome = "failure";
            recordSpanFailure(span, e);
            logger.error("Exception in notification heartbeat", { ...logFields, err: e });
          } finally {
            recordCronRun(logFields["sproot.cron.job"], elapsedSeconds(), outcome);
            running = false;
          }
        },
      );
    },
    () => {
      logger.warn("Notification heartbeat cron stopped.", logFields);
    },
    true,
    null,
    null,
    null,
    null,
    null,
    null,
    (err) => logger.error("Notification heartbeat cron error", { ...logFields, err }),
  );
}
