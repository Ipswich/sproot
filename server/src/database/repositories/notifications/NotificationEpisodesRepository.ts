import { Knex } from "knex";
import { IConditionEvaluations } from "@sproot/common/automation/IAutomationEventPayload";
import { SDBNotificationEpisode } from "@sproot/common/database/SDBNotificationEpisode";
import { NotificationEpisodeEndReason } from "@sproot/common/notifications/NotificationEpisode";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import type {
  INotificationEpisodesRepository,
  NotificationEpisodeChanges,
  NotificationEpisodeQuery,
} from "./INotificationEpisodesRepository";

const TABLE = "notification_episodes";

type NotificationEpisodeRow = {
  id: number;
  notification_action_id: number;
  triggered_at: Date;
  trigger_conditions: IConditionEvaluations;
  notified_at: Date | null;
  last_notified_at: Date | null;
  resolved_at: Date | null;
  resolve_conditions: IConditionEvaluations | null;
  end_reason: NotificationEpisodeEndReason | null;
  unknown_since: Date | null;
};

function toEpisode(row: NotificationEpisodeRow): SDBNotificationEpisode {
  return {
    id: row.id,
    notificationActionId: row.notification_action_id,
    triggeredAt: row.triggered_at,
    triggerConditions: row.trigger_conditions,
    notifiedAt: row.notified_at,
    lastNotifiedAt: row.last_notified_at,
    resolvedAt: row.resolved_at,
    resolveConditions: row.resolve_conditions,
    endReason: row.end_reason,
    unknownSince: row.unknown_since,
  };
}

export class NotificationEpisodesRepository
  extends BaseKnexRepository
  implements INotificationEpisodesRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAsync(query: NotificationEpisodeQuery): Promise<SDBNotificationEpisode[]> {
    const builder = this.connection<NotificationEpisodeRow>(TABLE).select("*");
    if (query.notificationActionId != null) {
      builder.where("notification_action_id", query.notificationActionId);
    }
    if (query.open === true) {
      builder.whereNull("resolved_at");
    } else if (query.open === false) {
      builder.whereNotNull("resolved_at");
    }
    const rows = await builder
      .orderBy("triggered_at", "desc")
      .orderBy("id", "desc")
      .limit(query.limit);
    return (rows as NotificationEpisodeRow[]).map(toEpisode);
  }

  async getOpenAsync(): Promise<SDBNotificationEpisode[]> {
    const rows = await this.connection<NotificationEpisodeRow>(TABLE)
      .whereNull("resolved_at")
      .select("*");
    return (rows as NotificationEpisodeRow[]).map(toEpisode);
  }

  async getLastNotifiedAtAsync(): Promise<Map<number, Date>> {
    const rows: { notification_action_id: number; notified_at: Date }[] = await this.connection(
      TABLE,
    )
      .whereNotNull("notified_at")
      .groupBy("notification_action_id")
      .select("notification_action_id")
      .max("notified_at as notified_at");
    return new Map(rows.map((row) => [row.notification_action_id, row.notified_at]));
  }

  async openAsync(
    notificationActionId: number,
    triggeredAt: Date,
    triggerConditions: IConditionEvaluations,
    notifiedAt: Date | null,
  ): Promise<number> {
    return this.insertAndGetIdAsync(TABLE, {
      notification_action_id: notificationActionId,
      triggered_at: triggeredAt,
      trigger_conditions: JSON.stringify(triggerConditions),
      notified_at: notifiedAt,
      last_notified_at: notifiedAt,
    });
  }

  async updateAsync(id: number, changes: NotificationEpisodeChanges): Promise<void> {
    const row: Record<string, Date | null> = {};
    if (changes.notifiedAt !== undefined) row["notified_at"] = changes.notifiedAt;
    if (changes.lastNotifiedAt !== undefined) row["last_notified_at"] = changes.lastNotifiedAt;
    if (changes.unknownSince !== undefined) row["unknown_since"] = changes.unknownSince;
    if (Object.keys(row).length === 0) {
      return;
    }
    await this.connection(TABLE).where("id", id).update(row);
  }

  async closeAsync(
    id: number,
    resolvedAt: Date,
    resolveConditions: IConditionEvaluations | null,
    endReason: NotificationEpisodeEndReason,
  ): Promise<void> {
    await this.connection(TABLE)
      .where("id", id)
      .update({
        resolved_at: resolvedAt,
        resolve_conditions: resolveConditions == null ? null : JSON.stringify(resolveConditions),
        end_reason: endReason,
        unknown_since: null,
      });
  }

  async purgeClosedAsync(retention: string): Promise<number> {
    return this.connection(TABLE)
      .whereNotNull("resolved_at")
      .andWhereRaw("resolved_at < now() - ?::interval", [retention])
      .delete();
  }
}
