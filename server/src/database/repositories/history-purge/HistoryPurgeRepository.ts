import type {
  HistoryPurgeBatchResult,
  HistoryPurgeEntry,
  HistoryTable,
  IHistoryPurgeRepository,
} from "./IHistoryPurgeRepository";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import { Knex } from "knex";

const QUEUE_TABLE = "history_purge_queue";
const DAY_MS = 24 * 60 * 60 * 1000;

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
      .select("historyTable", "deviceId", "queuedAt", "purgedBefore")
      .orderBy("queuedAt", "asc");
  }

  async deleteNextWindowAsync(
    entry: HistoryPurgeEntry,
    windowDays: number,
  ): Promise<HistoryPurgeBatchResult> {
    const deviceColumn = getDeviceColumn(entry.historyTable);
    const now = this.getCurrentTimestampValue();

    if (entry.purgedBefore && entry.purgedBefore >= now) {
      return { entry, deletedRows: 0, reachedPresent: true };
    }

    let windowStart = entry.purgedBefore;
    if (!windowStart) {
      const oldest = await this.connection(entry.historyTable)
        .where(deviceColumn, entry.deviceId)
        .min<{ oldest: Date | null }>("logTime as oldest")
        .first();
      if (!oldest?.oldest) {
        const updated = await this.#savePurgedBeforeAsync(entry, now);
        return { entry: updated, deletedRows: 0, reachedPresent: true };
      }
      windowStart = oldest.oldest;
    }

    // Both bounds are needed so TimescaleDB only scans the chunks inside the window.
    const windowEnd = new Date(windowStart.getTime() + windowDays * DAY_MS);
    const deletedRows = await this.connection(entry.historyTable)
      .where(deviceColumn, entry.deviceId)
      .andWhere("logTime", ">=", windowStart)
      .andWhere("logTime", "<", windowEnd)
      .delete();
    const updated = await this.#savePurgedBeforeAsync(entry, windowEnd);

    return { entry: updated, deletedRows, reachedPresent: windowEnd >= now };
  }

  async removeIfPurgedAsync(entry: HistoryPurgeEntry, graceSeconds: number): Promise<boolean> {
    const deviceColumn = getDeviceColumn(entry.historyTable);
    const historyRemains = (query: Knex.QueryBuilder) =>
      query.select(1).from(entry.historyTable).where(deviceColumn, entry.deviceId);

    const removed = await this.connection(QUEUE_TABLE)
      .where({ historyTable: entry.historyTable, deviceId: entry.deviceId })
      .andWhereRaw(`"queuedAt" <= NOW() - make_interval(secs => ?)`, [graceSeconds])
      .whereNotExists(historyRemains)
      .delete();
    if (removed > 0) {
      return true;
    }

    await this.connection(QUEUE_TABLE)
      .where({ historyTable: entry.historyTable, deviceId: entry.deviceId })
      .whereExists(historyRemains)
      .update({ purgedBefore: null });
    return false;
  }

  async #savePurgedBeforeAsync(
    entry: HistoryPurgeEntry,
    purgedBefore: Date,
  ): Promise<HistoryPurgeEntry> {
    await this.connection(QUEUE_TABLE)
      .where({ historyTable: entry.historyTable, deviceId: entry.deviceId })
      .update({ purgedBefore });
    return { ...entry, purgedBefore };
  }
}
