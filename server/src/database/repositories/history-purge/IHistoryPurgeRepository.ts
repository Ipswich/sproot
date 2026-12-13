export type HistoryTable = "output_data" | "sensor_data";

export interface HistoryPurgeEntry {
  historyTable: HistoryTable;
  deviceId: number;
  queuedAt: Date;
}

/** Queue of deleted outputs and sensors whose history rows are still to be removed. */
export interface IHistoryPurgeRepository {
  /** Returns queued entries, oldest first. */
  getQueueAsync(): Promise<HistoryPurgeEntry[]>;

  /**
   * Deletes the device's history rows that fall within `windowDays` of its oldest row,
   * and returns how many were deleted.
   */
  deleteOldestHistoryAsync(entry: HistoryPurgeEntry, windowDays: number): Promise<number>;

  /**
   * Removes the entry if the device has no history left and the entry was queued at least
   * `graceSeconds` ago. Returns whether it was removed.
   */
  removeIfPurgedAsync(entry: HistoryPurgeEntry, graceSeconds: number): Promise<boolean>;
}
