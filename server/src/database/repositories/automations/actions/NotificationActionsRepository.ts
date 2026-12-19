import type {
  INotificationActionsRepository,
  NotificationActionSettings,
} from "./INotificationActionsRepository";
import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import { Knex } from "knex";
import { BaseKnexRepository } from "../../utils/BaseKnexRepository";

const TABLE = "notification_actions";

const DESTINATION_IDS = `coalesce((
  select array_agg(nad.notification_destination_id order by nad.notification_destination_id)
  from notification_action_destinations nad
  where nad.notification_action_id = notification_actions.id
), '{}') as "destinationIds"`;

const COLUMNS = [
  "id",
  "automation_id as automationId",
  "subject",
  "content",
  "resolve_content as resolveContent",
  "severity",
  "notify_on_resolve as notifyOnResolve",
  "trigger_delay_seconds as triggerDelaySeconds",
  "resolve_delay_seconds as resolveDelaySeconds",
  "cooldown_seconds as cooldownSeconds",
  "renotify_seconds as renotifySeconds",
];

type DestinationIds = { destinationIds?: number[] | undefined };

function toRow(settings: Partial<NotificationActionSettings>): Record<string, unknown> {
  const row: Record<string, unknown> = {
    subject: settings.subject,
    content: settings.content,
    resolve_content: settings.resolveContent,
    severity: settings.severity,
    notify_on_resolve: settings.notifyOnResolve,
    trigger_delay_seconds: settings.triggerDelaySeconds,
    resolve_delay_seconds: settings.resolveDelaySeconds,
    cooldown_seconds: settings.cooldownSeconds,
    renotify_seconds: settings.renotifySeconds,
  };
  for (const key of Object.keys(row)) {
    if (row[key] === undefined) {
      delete row[key];
    }
  }
  return row;
}

export class NotificationActionsRepository
  extends BaseKnexRepository
  implements INotificationActionsRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  #select() {
    return this.connection(TABLE).select([...COLUMNS, this.connection.raw(DESTINATION_IDS)]);
  }

  async getAsync(automationId: number): Promise<SDBNotificationAction[]> {
    return this.#select().where("automation_id", automationId).orderBy("id", "asc");
  }

  async getAllAsync(): Promise<SDBNotificationAction[]> {
    return this.#select().orderBy("id", "asc");
  }

  async addAsync(
    automationId: number,
    action: Pick<NotificationActionSettings, "subject" | "content"> &
      Partial<NotificationActionSettings>,
  ): Promise<number> {
    return this.connection.transaction(async (transaction) => {
      const [row] = await transaction(TABLE)
        .insert({ automation_id: automationId, ...toRow(action) })
        .returning<{ id: number }[]>("id");
      await this.#replaceDestinationsAsync(transaction, row!.id, action);
      return row!.id;
    });
  }

  async getNotificationActionByIdAsync(actionId: number): Promise<SDBNotificationAction[]> {
    return this.#select().where("id", actionId);
  }

  async updateAsync(
    actionId: number,
    changes: Partial<NotificationActionSettings>,
  ): Promise<number> {
    const row = toRow(changes);
    return this.connection.transaction(async (transaction) => {
      const changed =
        Object.keys(row).length === 0
          ? (await transaction(TABLE).where("id", actionId).first("id")) == null
            ? 0
            : 1
          : await transaction(TABLE).where("id", actionId).update(row);
      if (changed > 0) {
        await this.#replaceDestinationsAsync(transaction, actionId, changes);
      }
      return changed;
    });
  }

  async #replaceDestinationsAsync(
    transaction: Knex.Transaction,
    actionId: number,
    { destinationIds }: DestinationIds,
  ): Promise<void> {
    if (destinationIds === undefined) {
      return;
    }
    await transaction("notification_action_destinations")
      .where("notification_action_id", actionId)
      .delete();
    if (destinationIds.length > 0) {
      await transaction("notification_action_destinations").insert(
        destinationIds.map((destinationId) => ({
          notification_action_id: actionId,
          notification_destination_id: destinationId,
        })),
      );
    }
  }

  async deleteAsync(actionId: number): Promise<void> {
    return this.connection(TABLE).where("id", actionId).delete();
  }

  async getDataUnavailableNotifiedAtAsync(): Promise<Map<number, Date>> {
    const rows: { id: number; data_unavailable_notified_at: Date }[] = await this.connection(TABLE)
      .whereNotNull("data_unavailable_notified_at")
      .select("id", "data_unavailable_notified_at");
    return new Map(rows.map((row) => [row.id, row.data_unavailable_notified_at]));
  }

  async setDataUnavailableNotifiedAtAsync(
    actionId: number,
    notifiedAt: Date | null,
  ): Promise<void> {
    await this.connection(TABLE)
      .where("id", actionId)
      .update({ data_unavailable_notified_at: notifiedAt });
  }
}
