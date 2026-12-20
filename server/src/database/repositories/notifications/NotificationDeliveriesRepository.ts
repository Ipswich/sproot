import { Knex } from "knex";
import { SDBNotificationDelivery } from "@sproot/common/database/SDBNotificationDelivery";
import {
  NotificationDeliveryKind,
  NotificationDeliveryStatus,
} from "@sproot/common/notifications/NotificationDelivery";
import { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import type {
  INotificationDeliveriesRepository,
  NewNotificationDelivery,
  NotificationDeliveryFailureSummary,
  NotificationDeliveryQuery,
} from "./INotificationDeliveriesRepository";

const TABLE = "notification_deliveries";

/** Statuses of messages that were, or will be, handed to Apprise. */
const CAP_STATUSES: NotificationDeliveryStatus[] = ["pending", "sending", "sent", "failed"];

type NotificationDeliveryRow = {
  id: number;
  notification_destination_id: number;
  notification_action_id: number | null;
  notification_episode_id: number | null;
  kind: NotificationDeliveryKind;
  title: string;
  body: string;
  severity: NotificationSeverity;
  status: NotificationDeliveryStatus;
  attempts: number;
  next_attempt_at: Date;
  last_error: string | null;
  created_at: Date;
  sent_at: Date | null;
};

function toDelivery(row: NotificationDeliveryRow): SDBNotificationDelivery {
  return {
    id: row.id,
    notificationDestinationId: row.notification_destination_id,
    notificationActionId: row.notification_action_id,
    notificationEpisodeId: row.notification_episode_id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    severity: row.severity,
    status: row.status,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    sentAt: row.sent_at,
  };
}

export class NotificationDeliveriesRepository
  extends BaseKnexRepository
  implements INotificationDeliveriesRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAsync(query: NotificationDeliveryQuery): Promise<SDBNotificationDelivery[]> {
    const builder = this.connection<NotificationDeliveryRow>(TABLE).select("*");
    if (query.notificationDestinationId != null) {
      builder.where("notification_destination_id", query.notificationDestinationId);
    }
    if (query.status != null) {
      builder.where("status", query.status);
    }
    const rows = await builder
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .limit(query.limit);
    return (rows as NotificationDeliveryRow[]).map(toDelivery);
  }

  async addAsync(delivery: NewNotificationDelivery): Promise<number> {
    return this.insertAndGetIdAsync(TABLE, {
      notification_destination_id: delivery.notificationDestinationId,
      notification_action_id: delivery.notificationActionId,
      notification_episode_id: delivery.notificationEpisodeId,
      kind: delivery.kind,
      title: delivery.title,
      body: delivery.body,
      severity: delivery.severity,
      status: delivery.status,
      next_attempt_at: delivery.nextAttemptAt,
      created_at: delivery.createdAt,
    });
  }

  async supersedePendingAsync(
    notificationActionId: number,
    notificationDestinationId: number,
    kinds: NotificationDeliveryKind[],
    notificationEpisodeId?: number | null,
  ): Promise<SDBNotificationDelivery[]> {
    const builder = this.connection(TABLE)
      .where({
        notification_action_id: notificationActionId,
        notification_destination_id: notificationDestinationId,
        status: "pending",
      })
      .whereIn("kind", kinds);
    if (notificationEpisodeId === null) {
      builder.whereNull("notification_episode_id");
    } else if (notificationEpisodeId !== undefined) {
      builder.where("notification_episode_id", notificationEpisodeId);
    }
    const rows = await builder.update({ status: "superseded" }).returning("*");
    return (rows as NotificationDeliveryRow[]).map(toDelivery);
  }

  async hasDeliveryAsync(
    notificationActionId: number,
    notificationDestinationId: number,
    kind: NotificationDeliveryKind,
    notificationEpisodeId: number | null,
    statuses: NotificationDeliveryStatus[],
  ): Promise<boolean> {
    const builder = this.connection(TABLE)
      .where({
        notification_action_id: notificationActionId,
        notification_destination_id: notificationDestinationId,
        kind,
      })
      .whereIn("status", statuses);
    if (notificationEpisodeId === null) {
      builder.whereNull("notification_episode_id");
    } else {
      builder.where("notification_episode_id", notificationEpisodeId);
    }
    return (await builder.first("id")) != null;
  }

  async countTowardCapAsync(notificationDestinationId: number, since: Date): Promise<number> {
    const [row] = await this.connection(TABLE)
      .where("notification_destination_id", notificationDestinationId)
      .whereIn("status", CAP_STATUSES)
      .whereNot("kind", "rate_limited")
      .where("created_at", ">=", since)
      .count<{ count: string }[]>("id as count");
    return Number(row?.count ?? 0);
  }

  async hasRateLimitNoticeSinceAsync(
    notificationDestinationId: number,
    since: Date,
  ): Promise<boolean> {
    const row = await this.connection(TABLE)
      .where({ notification_destination_id: notificationDestinationId, kind: "rate_limited" })
      .where("created_at", ">=", since)
      .first("id");
    return row != null;
  }

  async claimDueAsync(now: Date, limit: number): Promise<SDBNotificationDelivery[]> {
    const due = this.connection(TABLE)
      .select("id")
      .where("status", "pending")
      .where("next_attempt_at", "<=", now)
      .orderBy("next_attempt_at", "asc")
      .orderBy("id", "asc")
      .limit(limit)
      .forUpdate()
      .skipLocked();
    const rows = (await this.connection(TABLE)
      .whereIn("id", due)
      .update({ status: "sending" })
      .returning("*")) as NotificationDeliveryRow[];
    return rows
      .map(toDelivery)
      .sort((a, b) => a.nextAttemptAt.getTime() - b.nextAttemptAt.getTime() || a.id - b.id);
  }

  async requeueSendingAsync(): Promise<number> {
    return this.connection(TABLE).where("status", "sending").update({ status: "pending" });
  }

  async markSentAsync(id: number, sentAt: Date, attempts: number): Promise<void> {
    await this.connection(TABLE)
      .where({ id, status: "sending" })
      .update({ status: "sent", sent_at: sentAt, attempts, last_error: null });
  }

  async markRetryAsync(
    id: number,
    attempts: number,
    nextAttemptAt: Date,
    error: string,
  ): Promise<void> {
    await this.connection(TABLE).where({ id, status: "sending" }).update({
      status: "pending",
      attempts,
      next_attempt_at: nextAttemptAt,
      last_error: error,
    });
  }

  async markFailedAsync(id: number, attempts: number, error: string): Promise<void> {
    await this.connection(TABLE)
      .where({ id, status: "sending" })
      .update({ status: "failed", attempts, last_error: error });
  }

  async markCancelledAsync(id: number, reason: string): Promise<void> {
    await this.connection(TABLE)
      .where({ id, status: "sending" })
      .update({ status: "cancelled", last_error: reason });
  }

  async expirePendingAsync(createdBefore: Date): Promise<SDBNotificationDelivery[]> {
    const rows = await this.connection(TABLE)
      .where("status", "pending")
      .where("created_at", "<", createdBefore)
      .update({ status: "expired" })
      .returning("*");
    return (rows as NotificationDeliveryRow[]).map(toDelivery);
  }

  async getFailureSummaryAsync(since: Date): Promise<NotificationDeliveryFailureSummary[]> {
    const rows = (await this.connection(TABLE)
      .whereIn("status", ["failed", "expired"])
      .where("created_at", ">=", since)
      .groupBy("notification_destination_id")
      .select("notification_destination_id")
      .count("id as count")
      .max("created_at as last_failed_at")
      .orderBy("notification_destination_id")) as unknown as {
      notification_destination_id: number;
      count: string;
      last_failed_at: Date;
    }[];
    return rows.map((row) => ({
      notificationDestinationId: row.notification_destination_id,
      count: Number(row.count),
      lastFailedAt: row.last_failed_at,
    }));
  }

  async purgeAsync(retention: string): Promise<number> {
    return this.connection(TABLE)
      .whereNotIn("status", ["pending", "sending"])
      .andWhereRaw("created_at < now() - ?::interval", [retention])
      .whereNotExists((openEpisode) =>
        openEpisode
          .select(1)
          .from("notification_episodes")
          .whereRaw("notification_episodes.id = notification_deliveries.notification_episode_id")
          .whereNull("notification_episodes.resolved_at"),
      )
      .delete();
  }
}
