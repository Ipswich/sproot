import { SlidingWindowRateLimiter } from "../notifications/SlidingWindowRateLimiter";

/** Limits login attempts per client address. A successful login clears the address's attempts. */
export class LoginRateLimiter {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  readonly #limiters = new Map<string, SlidingWindowRateLimiter>();

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.#limit = limit;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  get trackedAddresses(): number {
    return this.#limiters.size;
  }

  /** Records an attempt and returns 0, or returns the seconds to wait when over the limit. */
  tryAcquire(address: string): number {
    for (const [key, limiter] of this.#limiters) {
      if (limiter.isIdle()) {
        this.#limiters.delete(key);
      }
    }
    let limiter = this.#limiters.get(address);
    if (!limiter) {
      limiter = new SlidingWindowRateLimiter(this.#limit, this.#windowMs, this.#now);
      this.#limiters.set(address, limiter);
    }
    return limiter.tryAcquire() ? 0 : limiter.retryAfterSeconds();
  }

  reset(address: string): void {
    this.#limiters.delete(address);
  }
}
