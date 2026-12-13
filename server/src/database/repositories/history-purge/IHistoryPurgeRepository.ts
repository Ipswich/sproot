export type HistoryTable = "output_data" | "sensor_data";

export interface HistoryPurgeEntry {
  historyTable: HistoryTable;
  deviceId: number;
  queuedAt: Date;
  /** History before this time has been deleted. Null until the first batch runs. */
  purgedBefore: Date | null;
}

export interface HistoryPurgeBatchResult {
  entry: HistoryPurgeEntry;
  deletedRows: number;
  /** True once the purged range has reached the present. */
  reachedPresent: boolean;
}

/** Queue of deleted outputs and sensors whose history rows are still to be removed. */
export interface IHistoryPurgeRepository {
  /** Returns queued entries, oldest first. */
  getQueueAsync(): Promise<HistoryPurgeEntry[]>;

  /**
   * Deletes the next `windowDays` of the device's history, starting at `purgedBefore` (or at the
   * oldest row when it is null), and saves the new `purgedBefore`.
   */
  deleteNextWindowAsync(
    entry: HistoryPurgeEntry,
    windowDays: number,
  ): Promise<HistoryPurgeBatchResult>;

  /**
   * Removes the entry if the device has no history left and the entry was queued at least
   * `graceSeconds` ago. If history remains, clears `purgedBefore` so the next batch starts again
   * from the oldest row. Returns whether the entry was removed.
   */
  removeIfPurgedAsync(entry: HistoryPurgeEntry, graceSeconds: number): Promise<boolean>;
}
