/** Runs one update at a time. Requests made during an update share the one that follows it. */
export class UpdateQueue {
  #updateAsync: () => Promise<void>;
  #lastUpdate: Promise<void> = Promise.resolve();
  #waitingUpdate: Promise<void> | null = null;
  #closed = false;

  constructor(updateAsync: () => Promise<void>) {
    this.#updateAsync = updateAsync;
  }

  /** Resolves once an update that started after this call has finished, and rejects if that update fails. */
  requestAsync(): Promise<void> {
    if (!this.#waitingUpdate) {
      this.#waitingUpdate = this.#lastUpdate.then(async () => {
        this.#waitingUpdate = null;
        if (!this.#closed) {
          await this.#updateAsync();
        }
      });
      this.#lastUpdate = this.#waitingUpdate.catch(() => {});
    }
    return this.#waitingUpdate;
  }

  /** Waits for the update in progress. Updates that have not started, and later requests, do nothing. */
  async closeAsync(): Promise<void> {
    this.#closed = true;
    await this.#lastUpdate;
  }
}
