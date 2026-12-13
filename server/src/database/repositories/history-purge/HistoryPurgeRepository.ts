import type {
  HistoryPurgeEntry,
  HistoryTable,
  IHistoryPurgeRepository,
} from "./IHistoryPurgeRepository";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import { Knex } from "knex";

const QUEUE_TABLE = "history_purge_queue";

const DEVICE_COLUMNS: Readonly<Record<HistoryTable, string>> = {
  output_data: "output_id",
  sensor_data: "sensor_id",
};

function getDeviceColumn(historyTable: string): string {
  const column = DEVICE_COLUMNS[historyTable as HistoryTable];
  if (!column) {
    throw new Error(`Invalid history table: ${historyTable}`);
  }
  return column;
}

export class HistoryPurgeRepository extends BaseKnexRepository implements IHistoryPurgeRepository {
  constructor(connection: Knex) {
    super(connection);
  }

  async getQueueAsync(): Promise<HistoryPurgeEntry[]> {
    return this.connection(QUEUE_TABLE)
      .select("historyTable", "deviceId", "queuedAt")
      .orderBy("queuedAt", "asc");
  }

  async deleteOldestHistoryAsync(entry: HistoryPurgeEntry, windowDays: number): Promise<number> {
    const deviceColumn = getDeviceColumn(entry.historyTable);
    const oldest = await this.connection(entry.historyTable)
      .where(deviceColumn, entry.deviceId)
      .min<{ oldest: Date | null }>("logTime as oldest")
      .first();
    if (!oldest?.oldest) {
      return 0;
    }

    const upperBound = new Date(oldest.oldest.getTime() + windowDays * 24 * 60 * 60 * 1000);
    return this.connection(entry.historyTable)
      .where(deviceColumn, entry.deviceId)
      .andWhere("logTime", "<", upperBound)
      .delete();
  }

  async removeIfPurgedAsync(entry: HistoryPurgeEntry, graceSeconds: number): Promise<boolean> {
    const deviceColumn = getDeviceColumn(entry.historyTable);
    const removed = await this.connection(QUEUE_TABLE)
      .where({ historyTable: entry.historyTable, deviceId: entry.deviceId })
      .andWhereRaw(`"queuedAt" <= NOW() - make_interval(secs => ?)`, [graceSeconds])
      .whereNotExists((query) =>
        query.select(1).from(entry.historyTable).where(deviceColumn, entry.deviceId),
      )
      .delete();
    return removed > 0;
  }
}
