import { assert } from "chai";
import { SlidingWindowRateLimiter } from "../SlidingWindowRateLimiter";

describe("SlidingWindowRateLimiter.ts", function () {
  it("allows up to the limit within the window, then refuses", function () {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter(2, 60_000, () => now);

    assert.isTrue(limiter.tryAcquire());
    now = 1_000;
    assert.isTrue(limiter.tryAcquire());
    assert.isFalse(limiter.tryAcquire());
    assert.equal(limiter.retryAfterSeconds(), 59);
  });

  it("allows again once the oldest attempt leaves the window", function () {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter(1, 60_000, () => now);

    assert.isTrue(limiter.tryAcquire());
    now = 59_999;
    assert.isFalse(limiter.tryAcquire());
    now = 60_000;
    assert.equal(limiter.retryAfterSeconds(), 0);
    assert.isTrue(limiter.tryAcquire());
  });

  it("does not count refused attempts", function () {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter(1, 10_000, () => now);

    limiter.tryAcquire();
    now = 5_000;
    limiter.tryAcquire();
    now = 10_000;
    assert.isTrue(limiter.tryAcquire());
  });
});
