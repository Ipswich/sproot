import winston from "winston";
import type { IHistoryPurgeRepository } from "../database/repositories/history-purge/IHistoryPurgeRepository";

export interface HistoryPurgeOptions {
  /** Days of history removed by one delete statement. Matches the hypertable chunk interval. */
  windowDays: number;
  /** Delete statements allowed in one run, shared across all queued devices. */
  maxBatchesPerRun: number;
  /** Minimum age of a queue entry before it can be removed. */
  graceSeconds: number;
}

export const DEFAULT_HISTORY_PURGE_OPTIONS: Readonly<HistoryPurgeOptions> = {
  windowDays: 1,
  maxBatchesPerRun: 30,
  graceSeconds: 300,
};

/**
 * Removes the history of deleted outputs and sensors in small batches. Database triggers queue a
 * device when its row is deleted; each run deletes a bounded amount of that device's history.
 *
 * Queue entries stay for `graceSeconds` after the delete so that a reading written just after
 * the delete is also removed.
 */
export class HistoryPurgeService {
  readonly #repository: IHistoryPurgeRepository;
  readonly #logger: winston.Logger;
  readonly #options: HistoryPurgeOptions;

  constructor(
    repository: IHistoryPurgeRepository,
    logger: winston.Logger,
    options: Partial<HistoryPurgeOptions> = {},
  ) {
    this.#repository = repository;
    this.#logger = logger;
    this.#options = { ...DEFAULT_HISTORY_PURGE_OPTIONS, ...options };
  }

  async purgeAsync(): Promise<void> {
    const queue = await this.#repository.getQueueAsync();
    let batchesLeft = this.#options.maxBatchesPerRun;

    for (const entry of queue) {
      if (batchesLeft <= 0) {
        return;
      }
      const name = `${entry.historyTable} for device ${entry.deviceId}`;
      try {
        let deletedRows = 0;
        while (batchesLeft > 0) {
          batchesLeft--;
          const deleted = await this.#repository.deleteOldestHistoryAsync(
            entry,
            this.#options.windowDays,
          );
          if (deleted === 0) {
            if (await this.#repository.removeIfPurgedAsync(entry, this.#options.graceSeconds)) {
              this.#logger.info(`Finished purging ${name}.`);
            }
            break;
          }
          deletedRows += deleted;
        }
        if (deletedRows > 0) {
          this.#logger.debug(`Purged ${deletedRows} rows of ${name}.`);
        }
      } catch (err) {
        this.#logger.error(`Failed to purge ${name}: ${err}`);
      }
    }
  }
}
