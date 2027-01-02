import { Knex } from "knex";
import { decrypt, encrypt } from "@sproot/common/utility/Crypto";
import { NotificationDestination } from "../../../notifications/NotificationDestination";
import { getEncryptionKey } from "../../../utils/encryptionKey";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import type {
  INotificationDestinationsRepository,
  NewNotificationDestination,
  NotificationDestinationChanges,
} from "./INotificationDestinationsRepository";
import type { NotificationDestinationRow, WrittenRow } from "../../Rows";

const TABLE = "notification_destinations";

function decryptOrNull(value: string): string | null {
  try {
    return decrypt(value, getEncryptionKey());
  } catch {
    return null;
  }
}

function toDestination(row: NotificationDestinationRow): NotificationDestination {
  return {
    id: row.id,
    name: row.name,
    appriseUrl: decryptOrNull(row.apprise_url),
    scheme: row.scheme,
    minSeverity: row.min_severity,
    maxPerHour: row.max_per_hour,
    maxBodyLength: row.max_body_length,
    enabled: row.enabled,
  };
}

export class NotificationDestinationsRepository
  extends BaseKnexRepository
  implements INotificationDestinationsRepository
{
  constructor(connection: Knex) {
    super(connection);
  }

  async getAllAsync(): Promise<NotificationDestination[]> {
    const rows = await this.table(TABLE).select("*").orderBy("id");
    return rows.map(toDestination);
  }

  async getByIdAsync(id: number): Promise<NotificationDestination | undefined> {
    const row = await this.table(TABLE).where("id", id).first();
    return row == null ? undefined : toDestination(row);
  }

  async addAsync(destination: NewNotificationDestination): Promise<number> {
    return this.insertAndGetIdAsync(TABLE, {
      name: destination.name,
      apprise_url: encrypt(destination.appriseUrl, getEncryptionKey()),
      scheme: destination.scheme,
      min_severity: destination.minSeverity,
      max_per_hour: destination.maxPerHour,
      max_body_length: destination.maxBodyLength,
      enabled: destination.enabled,
    });
  }

  async updateAsync(id: number, changes: NotificationDestinationChanges): Promise<number> {
    const values: WrittenRow<NotificationDestinationRow> = {};
    if (changes.name !== undefined) values.name = changes.name;
    if (changes.appriseUrl !== undefined) {
      values.apprise_url = encrypt(changes.appriseUrl, getEncryptionKey());
    }
    if (changes.scheme !== undefined) values.scheme = changes.scheme;
    if (changes.minSeverity !== undefined) values.min_severity = changes.minSeverity;
    if (changes.maxPerHour !== undefined) values.max_per_hour = changes.maxPerHour;
    if (changes.maxBodyLength !== undefined) values.max_body_length = changes.maxBodyLength;
    if (changes.enabled !== undefined) values.enabled = changes.enabled;

    if (Object.keys(values).length === 0) {
      return (await this.getByIdAsync(id)) == null ? 0 : 1;
    }
    return this.table(TABLE).where("id", id).update(values);
  }

  async deleteAsync(id: number): Promise<number> {
    return this.table(TABLE).where("id", id).delete();
  }
}
