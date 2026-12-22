type Attempt = { at: number; username: string };

/**
 * Limits login attempts per client address, whichever usernames they are for. A successful login
 * clears only the attempts for that username, so it cannot be used to keep guessing another user's
 * password.
 */
export class LoginRateLimiter {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  readonly #attempts = new Map<string, Attempt[]>();

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.#limit = limit;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  get trackedAddresses(): number {
    return this.#attempts.size;
  }

  /** Records an attempt and returns 0, or returns the seconds to wait when over the limit. */
  tryAcquire(address: string, username: string): number {
    const now = this.#now();
    this.#forgetExpired(now);
    const attempts = this.#attempts.get(address) ?? [];
    if (attempts.length >= this.#limit) {
      return Math.ceil((attempts[0]!.at + this.#windowMs - now) / 1000);
    }
    this.#attempts.set(address, [...attempts, { at: now, username: username.toLowerCase() }]);
    return 0;
  }

  /** Clears the attempts an address made for a username. */
  clear(address: string, username: string): void {
    this.#keep(address, (attempt) => attempt.username !== username.toLowerCase());
  }

  #forgetExpired(now: number): void {
    for (const address of this.#attempts.keys()) {
      this.#keep(address, (attempt) => now - attempt.at < this.#windowMs);
    }
  }

  #keep(address: string, predicate: (attempt: Attempt) => boolean): void {
    const kept = this.#attempts.get(address)?.filter(predicate) ?? [];
    if (kept.length > 0) {
      this.#attempts.set(address, kept);
    } else {
      this.#attempts.delete(address);
    }
  }
}
