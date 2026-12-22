import { assert } from "chai";
import { LoginRateLimiter } from "../LoginRateLimiter";

describe("LoginRateLimiter", () => {
  let now: number;
  let limiter: LoginRateLimiter;

  beforeEach(() => {
    now = 0;
    limiter = new LoginRateLimiter(2, 10_000, () => now);
  });

  it("limits each address separately", () => {
    assert.equal(limiter.tryAcquire("a"), 0);
    assert.equal(limiter.tryAcquire("a"), 0);
    assert.equal(limiter.tryAcquire("a"), 10);
    assert.equal(limiter.tryAcquire("b"), 0);
  });

  it("allows attempts again after the window", () => {
    limiter.tryAcquire("a");
    limiter.tryAcquire("a");
    now = 10_000;
    assert.equal(limiter.tryAcquire("a"), 0);
  });

  it("clears an address on reset", () => {
    limiter.tryAcquire("a");
    limiter.tryAcquire("a");
    limiter.reset("a");
    assert.equal(limiter.tryAcquire("a"), 0);
  });

  it("forgets addresses with no recent attempts", () => {
    limiter.tryAcquire("a");
    limiter.tryAcquire("b");
    now = 10_000;
    limiter.tryAcquire("c");
    assert.equal(limiter.trackedAddresses, 1);
  });
});
