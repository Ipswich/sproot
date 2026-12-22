import { Knex } from "knex";
import { decrypt, encrypt } from "@sproot/common/utility/Crypto";
import { SDBNotificationDestination } from "@sproot/common/database/SDBNotificationDestination";
import { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";
import { getEncryptionKey } from "../../../utils/encryptionKey";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import type {
  INotificationDestinationsRepository,
  NewNotificationDestination,
  NotificationDestinationChanges,
} from "./INotificationDestinationsRepository";

const TABLE = "notification_destinations";

type NotificationDestinationRow = {
  id: number;
  name: string;
  apprise_url: string;
  scheme: string;
  min_severity: NotificationSeverity;
  max_per_hour: number;
  max_body_length: number | null;
  enabled: boolean;
};

function decryptOrNull(value: string): string | null {
  try {
    return decrypt(value, getEncryptionKey());
  } catch {
    return null;
  }
}

function toDestination(row: NotificationDestinationRow): SDBNotificationDestination {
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

  async getAllAsync(): Promise<SDBNotificationDestination[]> {
    const rows: NotificationDestinationRow[] = await this.connection(TABLE)
      .select("*")
      .orderBy("id");
    return rows.map(toDestination);
  }

  async getByIdAsync(id: number): Promise<SDBNotificationDestination | undefined> {
    const row: NotificationDestinationRow | undefined = await this.connection(TABLE)
      .where("id", id)
      .first();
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
    const values: Partial<NotificationDestinationRow> = {};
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
    return this.connection(TABLE).where("id", id).update(values);
  }

  async deleteAsync(id: number): Promise<number> {
    return this.connection(TABLE).where("id", id).delete();
  }
}
