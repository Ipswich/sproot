import { meetsMinimumSeverity } from "@sproot/common/notifications/NotificationSeverity";
import { SDBNotificationDestination } from "@sproot/common/database/SDBNotificationDestination";
import type { ISprootTransaction } from "../database/ISprootDB";
import {
  INotificationSink,
  NotificationMessage,
} from "../automation/notifications/NotificationSink";
import { NotificationMessageRenderer } from "../automation/notifications/NotificationMessageRenderer";
import { MAX_TITLE_LENGTH, maxBodyLengthFor, truncate } from "./MessageLength";

const HOUR_MS = 3_600_000;

/**
 * Queues a message for each of its action's destinations that is enabled and accepts its
 * severity. A newer message for the same action and destination replaces one still pending; a
 * resolve that replaces its episode's unsent trigger is dropped with it. A destination past its
 * hourly cap records the message as suppressed, and gets one notice that the cap was reached.
 */
export class NotificationDispatcher implements INotificationSink {
  readonly #isDeliveryEnabled: () => boolean;
  readonly #renderer: NotificationMessageRenderer;
  readonly #now: () => Date;

  /** Nothing is queued while `isDeliveryEnabled` returns false, as when `APPRISE_URL` is not set. */
  constructor(
    isDeliveryEnabled: () => boolean,
    renderer: NotificationMessageRenderer,
    now: () => Date = () => new Date(),
  ) {
    this.#isDeliveryEnabled = isDeliveryEnabled;
    this.#renderer = renderer;
    this.#now = now;
  }

  async enqueueAsync(transaction: ISprootTransaction, message: NotificationMessage): Promise<void> {
    const destinationIds = new Set(message.action.destinationIds);
    if (destinationIds.size === 0 || !this.#isDeliveryEnabled()) {
      return;
    }
    const rendered = await this.#renderer.renderAsync(message);
    const now = this.#now();
    const hourAgo = new Date(now.getTime() - HOUR_MS);
    const destinations = (await transaction.notificationDestinations.getAllAsync()).filter(
      (destination) => destinationIds.has(destination.id),
    );

    for (const destination of destinations) {
      if (
        !destination.enabled ||
        !meetsMinimumSeverity(rendered.filterSeverity, destination.minSeverity)
      ) {
        continue;
      }
      const superseded = await transaction.notificationDeliveries.supersedePendingAsync(
        message.action.id,
        destination.id,
      );
      const replacesUnsentTrigger =
        message.kind === "resolved" &&
        superseded.some(
          (delivery) =>
            delivery.kind === "triggered" && delivery.notificationEpisodeId === message.episodeId,
        );
      const overCap =
        (await transaction.notificationDeliveries.countTowardCapAsync(destination.id, hourAgo)) >=
        destination.maxPerHour;

      await transaction.notificationDeliveries.addAsync({
        notificationDestinationId: destination.id,
        notificationActionId: message.action.id,
        notificationEpisodeId: message.episodeId,
        kind: message.kind,
        title: truncate(rendered.title, MAX_TITLE_LENGTH),
        body: truncate(
          rendered.body,
          maxBodyLengthFor(destination.scheme, destination.maxBodyLength),
        ),
        severity: rendered.severity,
        status: replacesUnsentTrigger ? "superseded" : overCap ? "suppressed" : "pending",
        nextAttemptAt: now,
        createdAt: now,
      });

      if (
        overCap &&
        !replacesUnsentTrigger &&
        !(await transaction.notificationDeliveries.hasRateLimitNoticeSinceAsync(
          destination.id,
          hourAgo,
        ))
      ) {
        await this.#enqueueRateLimitNoticeAsync(transaction, destination, now);
      }
    }
  }

  async #enqueueRateLimitNoticeAsync(
    transaction: ISprootTransaction,
    destination: SDBNotificationDestination,
    now: Date,
  ): Promise<void> {
    await transaction.notificationDeliveries.addAsync({
      notificationDestinationId: destination.id,
      notificationActionId: null,
      notificationEpisodeId: null,
      kind: "rate_limited",
      title: "Sproot: notification limit reached",
      body: truncate(
        `${destination.name} reached its limit of ${destination.maxPerHour} notifications an hour. Sproot records further notifications without sending them until the hour has passed.`,
        maxBodyLengthFor(destination.scheme, destination.maxBodyLength),
      ),
      severity: "warning",
      status: "pending",
      nextAttemptAt: now,
      createdAt: now,
    });
  }
}
