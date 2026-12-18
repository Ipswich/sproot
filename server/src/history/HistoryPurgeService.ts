import winston from "winston";
import type { IHistoryPurgeRepository } from "../database/repositories/history-purge/IHistoryPurgeRepository";

export interface HistoryPurgeOptions {
  /** Days of history removed by one delete statement. Matches the hypertable chunk interval. */
  windowDays: number;
  /** Delete statements allowed in one run, shared across all queued devices. */
  maxBatchesPerRun: number;
  /** Minimum age of a queue entry before it can be removed. */
  graceSeconds: number;
  /** Wait between delete statements in one run. */
  pauseMilliseconds: number;
}

export const DEFAULT_HISTORY_PURGE_OPTIONS: Readonly<HistoryPurgeOptions> = {
  windowDays: 1,
  maxBatchesPerRun: 30,
  graceSeconds: 300,
  pauseMilliseconds: 1000,
};

/**
 * Removes the history of deleted outputs and sensors in small batches. Database triggers queue a
 * device when its row is deleted; each run deletes a bounded number of one-window batches,
 * oldest first.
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
    let hasRunBatch = false;

    for (const queuedEntry of queue) {
      if (batchesLeft <= 0) {
        return;
      }
      const name = `${queuedEntry.historyTable} for device ${queuedEntry.deviceId}`;
      try {
        let entry = queuedEntry;
        let deletedRows = 0;
        while (batchesLeft > 0) {
          batchesLeft--;
          if (hasRunBatch) {
            await new Promise((resolve) => setTimeout(resolve, this.#options.pauseMilliseconds));
          }
          hasRunBatch = true;
          const result = await this.#repository.deleteNextWindowAsync(
            entry,
            this.#options.windowDays,
          );
          entry = result.entry;
          deletedRows += result.deletedRows;
          if (result.reachedPresent) {
            if (await this.#repository.removeIfPurgedAsync(entry, this.#options.graceSeconds)) {
              this.#logger.info(`Finished purging ${name}.`);
            }
            break;
          }
        }
        if (deletedRows > 0) {
          this.#logger.debug(`Purged ${deletedRows} rows of ${name}.`);
        }
      } catch (err) {
        this.#logger.error("Failed to purge history", {
          "sproot.database.table": queuedEntry.historyTable,
          "sproot.history.device.id": queuedEntry.deviceId,
          err,
        });
      }
    }
  }
}
