/** Allows at most `limit` attempts in any `windowMs` period. */
export class SlidingWindowRateLimiter {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  #attempts: number[] = [];

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.#limit = limit;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  /** Records an attempt and returns true, or returns false without recording when over the limit. */
  tryAcquire(): boolean {
    const now = this.#now();
    this.#attempts = this.#attempts.filter((attempt) => now - attempt < this.#windowMs);
    if (this.#attempts.length >= this.#limit) {
      return false;
    }
    this.#attempts.push(now);
    return true;
  }

  /** Whether no attempt falls within the current window. */
  isIdle(): boolean {
    const now = this.#now();
    return this.#attempts.every((attempt) => now - attempt >= this.#windowMs);
  }

  /** Whole seconds until the next attempt is allowed, or 0 when one is allowed now. */
  retryAfterSeconds(): number {
    const now = this.#now();
    const active = this.#attempts.filter((attempt) => now - attempt < this.#windowMs);
    if (active.length < this.#limit) {
      return 0;
    }
    return Math.ceil((active[0]! + this.#windowMs - now) / 1000);
  }
}
