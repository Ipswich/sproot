import { meetsMinimumSeverity } from "@sproot/common/notifications/NotificationSeverity";
import { SDBNotificationDestination } from "@sproot/common/database/SDBNotificationDestination";
import type { ISprootTransaction } from "../database/ISprootDB";
import {
  INotificationSink,
  NotificationMessage,
} from "../automation/notifications/NotificationSink";
import { NotificationMessageRenderer } from "../automation/notifications/NotificationMessageRenderer";
import { NotificationMessageKind } from "../automation/notifications/NotificationStateMachine";
import { NotificationDeliveryStatus } from "@sproot/common/notifications/NotificationDelivery";
import { MAX_TITLE_LENGTH, maxBodyLengthFor, truncate } from "./MessageLength";

const HOUR_MS = 3_600_000;

/**
 * The kinds of unsent message a new message replaces, whether only those of its own episode, and
 * the replaced kind that drops the new message along with it. A data notice never replaces a
 * trigger, reminder or resolve, nor the other way round.
 */
const REPLACES: Record<
  NotificationMessageKind,
  {
    kinds: NotificationMessageKind[];
    sameEpisode: boolean;
    cancelsWith: NotificationMessageKind | null;
  }
> = {
  triggered: { kinds: [], sameEpisode: true, cancelsWith: null },
  renotify: { kinds: ["renotify"], sameEpisode: true, cancelsWith: null },
  resolved: { kinds: ["triggered", "renotify"], sameEpisode: true, cancelsWith: "triggered" },
  data_unavailable: { kinds: [], sameEpisode: false, cancelsWith: null },
  data_restored: {
    kinds: ["data_unavailable"],
    sameEpisode: false,
    cancelsWith: "data_unavailable",
  },
};

/** Trigger statuses that let a resolve follow: the trigger reached the destination or is being sent. */
const TRIGGER_ON_ITS_WAY_OR_SENT: NotificationDeliveryStatus[] = ["sending", "sent"];

/**
 * Queues a message for each of its action's destinations that is enabled, has a readable address
 * and accepts the action's severity. A newer message replaces the unsent ones it makes out of date
 * (see `REPLACES`); a resolve is dropped unless its episode's trigger reached the destination or is
 * being sent, a "data restored" that replaces an unsent "data unavailable" is dropped with it, and
 * a reminder is dropped while its episode's trigger is unsent. A message already being sent is never replaced. A destination past its hourly cap
 * records the message as suppressed, and gets one notice that the cap was reached.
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
        destination.appriseUrl == null ||
        !meetsMinimumSeverity(message.action.severity, destination.minSeverity)
      ) {
        continue;
      }
      const dropped = await this.#replaceUnsentAsync(transaction, message, destination.id);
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
        status: dropped ? "superseded" : overCap ? "suppressed" : "pending",
        nextAttemptAt: now,
        createdAt: now,
      });

      if (
        overCap &&
        !dropped &&
        !(await transaction.notificationDeliveries.hasRateLimitNoticeSinceAsync(
          destination.id,
          hourAgo,
        ))
      ) {
        await this.#enqueueRateLimitNoticeAsync(transaction, destination, now);
      }
    }
  }

  /** Supersedes the unsent messages `message` replaces, and returns whether `message` is dropped too. */
  async #replaceUnsentAsync(
    transaction: ISprootTransaction,
    message: NotificationMessage,
    destinationId: number,
  ): Promise<boolean> {
    const deliveries = transaction.notificationDeliveries;
    const hasTrigger = (statuses: NotificationDeliveryStatus[]) =>
      deliveries.hasDeliveryAsync(
        message.action.id,
        destinationId,
        "triggered",
        message.episodeId,
        statuses,
      );
    if (message.kind === "renotify" && (await hasTrigger(["pending"]))) {
      return true;
    }
    const { kinds, sameEpisode, cancelsWith } = REPLACES[message.kind];
    if (kinds.length === 0) {
      return false;
    }
    const superseded = await deliveries.supersedePendingAsync(
      message.action.id,
      destinationId,
      kinds,
      sameEpisode ? message.episodeId : undefined,
    );
    if (superseded.some((delivery) => delivery.kind === cancelsWith)) {
      return true;
    }
    return message.kind === "resolved" && !(await hasTrigger(TRIGGER_ON_ITS_WAY_OR_SENT));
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
