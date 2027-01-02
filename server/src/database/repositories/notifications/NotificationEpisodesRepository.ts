import { Knex } from "knex";
import { IConditionEvaluations } from "@sproot/common/automation/IAutomationEventPayload";
import { NotificationEpisode } from "../../../notifications/NotificationEpisode";
import { NotificationEpisodeEndReason } from "@sproot/common/notifications/NotificationEpisode";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import type {
  INotificationEpisodesRepository,
  NotificationEpisodeChanges,
  NotificationEpisodeQuery,
} from "./INotificationEpisodesRepository";
import type { NotificationEpisodeRow, WrittenRow } from "../../Rows";

const TABLE = "notification_episodes";

function toEpisode(row: NotificationEpisodeRow): NotificationEpisode {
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

  async getAsync(query: NotificationEpisodeQuery): Promise<NotificationEpisode[]> {
    const builder = this.table(TABLE).select("*");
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
    return rows.map(toEpisode);
  }

  async getOpenAsync(): Promise<NotificationEpisode[]> {
    const rows = await this.table(TABLE).whereNull("resolved_at").select("*");
    return rows.map(toEpisode);
  }

  async getLastNotifiedAtAsync(): Promise<Map<number, Date>> {
    const rows: { notification_action_id: number; notified_at: Date }[] = await this.table(TABLE)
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
    const row: WrittenRow<NotificationEpisodeRow> = {};
    if (changes.notifiedAt !== undefined) row.notified_at = changes.notifiedAt;
    if (changes.lastNotifiedAt !== undefined) row.last_notified_at = changes.lastNotifiedAt;
    if (changes.unknownSince !== undefined) row.unknown_since = changes.unknownSince;
    if (Object.keys(row).length === 0) {
      return;
    }
    await this.table(TABLE).where("id", id).update(row);
  }

  async closeAsync(
    id: number,
    resolvedAt: Date,
    resolveConditions: IConditionEvaluations | null,
    endReason: NotificationEpisodeEndReason,
  ): Promise<void> {
    await this.table(TABLE)
      .where("id", id)
      .update({
        resolved_at: resolvedAt,
        resolve_conditions: resolveConditions == null ? null : JSON.stringify(resolveConditions),
        end_reason: endReason,
        unknown_since: null,
      });
  }

  async purgeClosedAsync(retention: string): Promise<number> {
    return this.table(TABLE)
      .whereNotNull("resolved_at")
      .andWhereRaw("resolved_at < now() - ?::interval", [retention])
      .delete();
  }
}
