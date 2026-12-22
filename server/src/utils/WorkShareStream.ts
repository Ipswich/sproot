import { Transform, TransformCallback } from "node:stream";

const BURST_MS = 1000;
const MAX_REST_MS = 10_000;

/**
 * Passes data through unchanged, resting between bursts so that its source works for about the
 * given share of the time.
 *
 * A rest is proportional to how long the burst before it took, so a fast machine finishes sooner
 * and a busy one rests for longer. The source also works at the start of each rest, until the
 * buffers between them are full, so its real share is somewhat higher.
 */
export class WorkShareStream extends Transform {
  readonly #restPerWork: number;
  #burstStartedAt = performance.now();
  #restTimer: NodeJS.Timeout | undefined;

  constructor(share: number) {
    super();
    if (!(share > 0 && share <= 1)) {
      throw new RangeError("share must be greater than 0 and at most 1");
    }
    this.#restPerWork = 1 / share - 1;
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    const workedMs = performance.now() - this.#burstStartedAt;
    if (workedMs < BURST_MS) {
      callback(null, chunk);
      return;
    }
    this.#restTimer = setTimeout(
      () => {
        this.#burstStartedAt = performance.now();
        callback(null, chunk);
      },
      Math.min(workedMs * this.#restPerWork, MAX_REST_MS),
    );
  }

  override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
    clearTimeout(this.#restTimer);
    callback(error);
  }
}
