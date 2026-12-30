import winston from "winston";
import type { INotificationDeliveriesRepository } from "../database/repositories/notifications/INotificationDeliveriesRepository";
import type { INotificationEpisodesRepository } from "../database/repositories/notifications/INotificationEpisodesRepository";
import type { ISettingsRepository } from "../database/settings/ISettingsRepository";
import { SETTINGS } from "../database/settings/SettingsSchema";

/** How long sent, failed and dropped deliveries are kept. */
export const NOTIFICATION_DELIVERY_RETENTION = "30 days";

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

/**
 * Deletes deliveries older than `NOTIFICATION_DELIVERY_RETENTION` that are no longer pending and
 * whose episode has ended.
 */
export async function purgeNotificationDeliveriesAsync(
  deliveries: INotificationDeliveriesRepository,
  logger: winston.Logger,
): Promise<number> {
  const deleted = await deliveries.purgeAsync(NOTIFICATION_DELIVERY_RETENTION);
  if (deleted > 0) {
    logger.info(
      `Purged ${deleted} notification deliveries older than ${NOTIFICATION_DELIVERY_RETENTION}.`,
    );
  }
  return deleted;
}
