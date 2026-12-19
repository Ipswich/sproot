import winston from "winston";
import type { INotificationEpisodesRepository } from "../../database/repositories/notifications/INotificationEpisodesRepository";
import type { ISettingsRepository } from "../../database/settings/ISettingsRepository";
import { SETTINGS } from "../../database/settings/SettingsSchema";

/** Deletes closed episodes older than the episode retention setting. A null setting keeps them all. */
export async function purgeNotificationEpisodesAsync(
  episodes: INotificationEpisodesRepository,
  settings: ISettingsRepository,
  logger: winston.Logger,
): Promise<number> {
  const retention = await settings.getAsync(SETTINGS.notifications.episode_retention);
  if (retention == null) {
    return 0;
  }
  const deleted = await episodes.purgeClosedAsync(retention);
  if (deleted > 0) {
    logger.info(`Purged ${deleted} notification episodes older than ${retention}.`);
  }
  return deleted;
}
