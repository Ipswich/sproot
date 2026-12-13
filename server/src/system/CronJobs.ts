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

export function createAutomationsCronJob(
  automationService: AutomationService,
  logger: winston.Logger,
) {
  let running = false;
  return new CronJob(
    Constants.CRON.EVERY_SECOND,
    async function () {
      if (running) {
        logger.warn("Automation cron skipped: previous job still running.");
        return;
      }
      running = true;
      const profiler = logger.startTimer();
      try {
        await automationService.evaluateAllAutomationsAsync(new Date());
      } catch (e) {
        logger.error(`Exception in automation loop: ${e}`);
      } finally {
        profiler.done({ message: "Automation loop time", level: "debug" });
        running = false;
      }
    },
    () => {
      logger.warn("Automation cron stopped.");
    },
    true,
    null,
    null,
    null,
    null,
    null,
    true,
    (err) => logger.error(`Automation cron error: ${err}`),
  );
}

export function createDatabaseUpdateCronJob(
  sensorList: SensorList,
  outputList: OutputList,
  logger: winston.Logger,
) {
  let running = false;
  return new CronJob(
    Constants.CRON.EVERY_MINUTE,
    async function () {
      if (running) {
        logger.warn("Database update cron skipped: previous job still running.");
        return;
      }
      running = true;
      try {
        await sensorList.updateDataStoresAsync();
        await outputList.updateDataStoresAsync();
      } catch (e) {
        logger.error(`Exception in database update loop: ${e}`);
      } finally {
        running = false;
      }
    },
    () => {
      logger.warn("Database update cron stopped.");
    },
    true,
    null,
    null,
    null,
    null,
    null,
    null,
    (err) => logger.error(`State update cron error: ${err}`),
  );
}

export function createBackupCronJob(
  systemRepository: ISystemRepository,
  settingsRepository: ISettingsRepository,
  logger: winston.Logger,
) {
  let running = false;
  return new CronJob(
    Constants.CRON.DAILY_AT_MIDNIGHT,
    async function () {
      if (running) {
        logger.warn("Backup cron skipped: previous job still running.");
        return;
      }
      running = true;
      const profiler = logger.startTimer();
      try {
        logger.info("Starting scheduled backup...");
        await Backups.createAsync(systemRepository, logger);
        const retentionSetting = await settingsRepository.getAsync(
          SETTINGS.system.backup_retention,
        );
        await Backups.runRetentionPolicyAsync(logger, Constants.BACKUP_DIRECTORY, retentionSetting);
      } catch (e) {
        logger.error(`Exception in backup loop: ${e}`);
      } finally {
        profiler.done({ message: "Backup loop time", level: "debug" });
        running = false;
      }
    },
    () => {
      logger.warn("Backup cron stopped.");
    },
    true,
    null,
    null,
    null,
    null,
    null,
    true,
    (err) => logger.error(`Backup cron error: ${err}`),
  );
}

/** Second 15 of every minute, away from the readings write at second 0. */
const HISTORY_PURGE_SCHEDULE = "15 * * * * *";

export function createHistoryPurgeCronJob(
  historyPurgeService: HistoryPurgeService,
  logger: winston.Logger,
) {
  let running = false;
  return new CronJob(
    HISTORY_PURGE_SCHEDULE,
    async function () {
      if (running) {
        logger.warn("History purge cron skipped: previous job still running.");
        return;
      }
      running = true;
      try {
        await historyPurgeService.purgeAsync();
      } catch (e) {
        logger.error(`Exception in history purge loop: ${e}`);
      } finally {
        running = false;
      }
    },
    () => {
      logger.warn("History purge cron stopped.");
    },
    true,
    null,
    null,
    null,
    null,
    null,
    null,
    (err) => logger.error(`History purge cron error: ${err}`),
  );
}
