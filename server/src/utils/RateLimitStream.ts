import { Transform, TransformCallback } from "node:stream";
import { setTimeout as delayAsync } from "node:timers/promises";

/** Passes data through unchanged at no more than the given average rate, slowing its source down. */
export class RateLimitStream extends Transform {
  readonly #bytesPerSecond: number;
  readonly #abortController = new AbortController();
  #nextChunkAt = 0;

  constructor(bytesPerSecond: number) {
    super();
    if (!(bytesPerSecond > 0)) {
      throw new RangeError("bytesPerSecond must be greater than 0");
    }
    this.#bytesPerSecond = bytesPerSecond;
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    const now = performance.now();
    this.#nextChunkAt =
      Math.max(now, this.#nextChunkAt) + (chunk.length / this.#bytesPerSecond) * 1000;
    delayAsync(this.#nextChunkAt - now, undefined, { signal: this.#abortController.signal }).then(
      () => callback(null, chunk),
      (error: Error) => callback(error),
    );
  }

  override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
    this.#abortController.abort();
    callback(error);
  }
}
