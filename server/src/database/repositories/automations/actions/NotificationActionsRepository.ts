import type {
  INotificationActionsRepository,
  NotificationActionConfiguration,
} from "./INotificationActionsRepository";
import { NotificationAction } from "../../../../automation/notifications/NotificationAction";
import { Knex } from "knex";
import { BaseKnexRepository, queryTable } from "../../utils/BaseKnexRepository";
import type { NotificationActionRow, WrittenRow } from "../../../Rows";

const TABLE = "notification_actions";

const DESTINATION_IDS = `coalesce((
  select array_agg(nad.notification_destination_id order by nad.notification_destination_id)
  from notification_action_destinations nad
  where nad.notification_action_id = notification_actions.id
), '{}') as "destinationIds"`;

type NotificationActionRowWithDestinations = NotificationActionRow & { destinationIds: number[] };

function toNotificationAction(row: NotificationActionRowWithDestinations): NotificationAction {
  return {
    id: row.id,
    automationId: row.automation_id,
    subject: row.subject,
    content: row.content,
    resolveContent: row.resolve_content,
    severity: row.severity,
    notifyOnResolve: row.notify_on_resolve,
    triggerDelaySeconds: row.trigger_delay_seconds,
    resolveDelaySeconds: row.resolve_delay_seconds,
    cooldownSeconds: row.cooldown_seconds,
    renotifySeconds: row.renotify_seconds,
    destinationIds: row.destinationIds,
  };
}

type DestinationIds = { destinationIds?: number[] | undefined };

function toRow(
  configuration: Partial<NotificationActionConfiguration>,
): WrittenRow<NotificationActionRow> {
  const row: WrittenRow<NotificationActionRow> = {
    subject: configuration.subject,
    content: configuration.content,
    resolve_content: configuration.resolveContent,
    severity: configuration.severity,
    notify_on_resolve: configuration.notifyOnResolve,
    trigger_delay_seconds: configuration.triggerDelaySeconds,
    resolve_delay_seconds: configuration.resolveDelaySeconds,
    cooldown_seconds: configuration.cooldownSeconds,
    renotify_seconds: configuration.renotifySeconds,
  };
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));
}

export class NotificationActionsRepository
  extends BaseKnexRepository
  implements INotificationActionsRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  #select() {
    return this.table(TABLE).select<NotificationActionRowWithDestinations[]>(
      `${TABLE}.*`,
      this.connection.raw(DESTINATION_IDS),
    );
  }

  async getAsync(automationId: number): Promise<NotificationAction[]> {
    return (await this.#select().where("automation_id", automationId).orderBy("id", "asc")).map(
      toNotificationAction,
    );
  }

  async getAllAsync(): Promise<NotificationAction[]> {
    return (await this.#select().orderBy("id", "asc")).map(toNotificationAction);
  }

  async addAsync(
    automationId: number,
    action: Pick<NotificationActionConfiguration, "subject" | "content"> &
      Partial<NotificationActionConfiguration>,
  ): Promise<number> {
    return this.connection.transaction(async (transaction) => {
      const [row] = await queryTable(transaction, TABLE)
        .insert({ automation_id: automationId, ...toRow(action) })
        .returning<{ id: number }[]>("id");
      await this.#replaceDestinationsAsync(transaction, row!.id, action);
      return row!.id;
    });
  }

  async getNotificationActionByIdAsync(actionId: number): Promise<NotificationAction[]> {
    return (await this.#select().where("id", actionId)).map(toNotificationAction);
  }

  async updateAsync(
    actionId: number,
    changes: Partial<NotificationActionConfiguration>,
  ): Promise<number> {
    const row = toRow(changes);
    return this.connection.transaction(async (transaction) => {
      const changed =
        Object.keys(row).length === 0
          ? (await queryTable(transaction, TABLE).where("id", actionId).first("id")) == null
            ? 0
            : 1
          : await queryTable(transaction, TABLE).where("id", actionId).update(row);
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
    await queryTable(transaction, "notification_action_destinations")
      .where("notification_action_id", actionId)
      .delete();
    if (destinationIds.length > 0) {
      await queryTable(transaction, "notification_action_destinations").insert(
        destinationIds.map((destinationId) => ({
          notification_action_id: actionId,
          notification_destination_id: destinationId,
        })),
      );
    }
  }

  async deleteAsync(actionId: number): Promise<void> {
    return this.table(TABLE).where("id", actionId).delete();
  }

  async getDataUnavailableNotifiedAtAsync(): Promise<Map<number, Date>> {
    const rows: { id: number; data_unavailable_notified_at: Date }[] = await this.table(TABLE)
      .whereNotNull("data_unavailable_notified_at")
      .select("id", "data_unavailable_notified_at");
    return new Map(rows.map((row) => [row.id, row.data_unavailable_notified_at]));
  }

  async setDataUnavailableNotifiedAtAsync(
    actionId: number,
    notifiedAt: Date | null,
  ): Promise<void> {
    await this.table(TABLE)
      .where("id", actionId)
      .update({ data_unavailable_notified_at: notifiedAt });
  }
}
