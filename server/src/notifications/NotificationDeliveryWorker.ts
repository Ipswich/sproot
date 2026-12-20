import winston from "winston";
import { SDBNotificationDelivery } from "@sproot/common/database/SDBNotificationDelivery";
import { SDBNotificationDestination } from "@sproot/common/database/SDBNotificationDestination";
import type { ISprootDB } from "../database/ISprootDB";
import { SETTINGS } from "../database/settings/SettingsSchema";
import { durationToMilliseconds } from "../utils/DurationValidation";
import { recordNotificationDelivery } from "../telemetry/Metrics";
import { AppriseClient } from "./AppriseClient";

const FIRST_RETRY_DELAY_MS = 30_000;
const MAX_RETRY_DELAY_MS = 900_000;
const DEFAULT_BATCH_SIZE = 20;

type WorkerDB = Pick<ISprootDB, "notificationDeliveries" | "notificationDestinations" | "settings">;

/** The wait before the next attempt: 30 seconds, doubling with each failure, at most 15 minutes. */
export function retryDelayMs(attempts: number): number {
  return Math.min(FIRST_RETRY_DELAY_MS * 2 ** Math.max(attempts - 1, 0), MAX_RETRY_DELAY_MS);
}

/**
 * Sends due messages from the outbox through Apprise. A rejected URL (HTTP 400) fails a message
 * at once; any other failure retries it until it is older than `notifications.max_delivery_age`,
 * when it expires. Messages are claimed before they are sent, so a newer message cannot replace
 * one already on its way. Destinations are sent to in parallel, each one message at a time.
 */
export class NotificationDeliveryWorker {
  readonly #db: WorkerDB;
  readonly #client: AppriseClient;
  readonly #logger: winston.Logger;
  readonly #batchSize: number;
  #requeued = false;

  constructor(
    db: WorkerDB,
    client: AppriseClient,
    logger: winston.Logger,
    batchSize = DEFAULT_BATCH_SIZE,
  ) {
    this.#db = db;
    this.#client = client;
    this.#logger = logger;
    this.#batchSize = batchSize;
  }

  async runAsync(now = new Date()): Promise<void> {
    if (!this.#requeued) {
      const requeued = await this.#db.notificationDeliveries.requeueSendingAsync();
      if (requeued > 0) {
        this.#logger.info(`Requeued ${requeued} notifications left sending by a restart.`);
      }
      this.#requeued = true;
    }
    await this.#expireAsync(now);
    const due = await this.#db.notificationDeliveries.claimDueAsync(now, this.#batchSize);
    if (due.length === 0) {
      return;
    }
    const destinations = new Map(
      (await this.#db.notificationDestinations.getAllAsync()).map((destination) => [
        destination.id,
        destination,
      ]),
    );
    const byDestination = new Map<number, SDBNotificationDelivery[]>();
    for (const delivery of due) {
      const queue = byDestination.get(delivery.notificationDestinationId) ?? [];
      queue.push(delivery);
      byDestination.set(delivery.notificationDestinationId, queue);
    }
    await Promise.all(
      Array.from(byDestination, async ([destinationId, deliveries]) => {
        for (const delivery of deliveries) {
          await this.#deliverAsync(delivery, destinations.get(destinationId), now);
        }
      }),
    );
  }

  async #expireAsync(now: Date): Promise<void> {
    const maxAge = await this.#db.settings.getAsync(SETTINGS.notifications.max_delivery_age);
    const maxAgeMs = maxAge == null ? null : durationToMilliseconds(maxAge);
    if (maxAgeMs == null) {
      return;
    }
    const expired = await this.#db.notificationDeliveries.expirePendingAsync(
      new Date(now.getTime() - maxAgeMs),
    );
    for (const delivery of expired) {
      recordNotificationDelivery(delivery.notificationDestinationId, "expired");
      this.#logger.warn(
        `Notification ${delivery.id} to destination ${delivery.notificationDestinationId} expired before it could be sent.`,
        { "sproot.notification.delivery_id": delivery.id },
      );
    }
  }

  async #deliverAsync(
    delivery: SDBNotificationDelivery,
    destination: SDBNotificationDestination | undefined,
    now: Date,
  ): Promise<void> {
    const attempts = delivery.attempts + 1;
    const fields = {
      "sproot.notification.delivery_id": delivery.id,
      "sproot.notification.destination_id": delivery.notificationDestinationId,
    };
    const cancelled =
      destination == null
        ? "The destination was deleted."
        : !destination.enabled
          ? "The destination is disabled."
          : null;
    if (cancelled != null) {
      await this.#db.notificationDeliveries.markCancelledAsync(delivery.id, cancelled);
      recordNotificationDelivery(delivery.notificationDestinationId, "cancelled");
      this.#logger.info(`Notification ${delivery.id} was not sent: ${cancelled}`, fields);
      return;
    }
    if (destination!.appriseUrl == null) {
      const reason =
        "The destination's Apprise URL could not be decrypted and must be entered again.";
      await this.#db.notificationDeliveries.markFailedAsync(delivery.id, delivery.attempts, reason);
      recordNotificationDelivery(delivery.notificationDestinationId, "failed");
      this.#logger.warn(`Notification ${delivery.id} was not sent: ${reason}`, fields);
      return;
    }

    const result = await this.#client.sendAsync({
      url: destination!.appriseUrl!,
      title: delivery.title,
      body: delivery.body,
      type: delivery.severity,
    });
    if (result.ok) {
      await this.#db.notificationDeliveries.markSentAsync(delivery.id, new Date(), attempts);
      recordNotificationDelivery(delivery.notificationDestinationId, "sent");
      return;
    }
    if (result.statusCode === 400) {
      await this.#db.notificationDeliveries.markFailedAsync(delivery.id, attempts, result.reason);
      recordNotificationDelivery(delivery.notificationDestinationId, "failed");
      this.#logger.warn(`Notification ${delivery.id} failed: ${result.reason}`, fields);
      return;
    }
    await this.#db.notificationDeliveries.markRetryAsync(
      delivery.id,
      attempts,
      new Date(now.getTime() + retryDelayMs(attempts)),
      result.reason,
    );
    recordNotificationDelivery(delivery.notificationDestinationId, "retry");
    this.#logger.warn(`Notification ${delivery.id} will be retried: ${result.reason}`, fields);
  }
}
