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
    assert.equal(limiter.tryAcquire("a", "ada"), 0);
    assert.equal(limiter.tryAcquire("a", "ada"), 0);
    assert.equal(limiter.tryAcquire("a", "ada"), 10);
    assert.equal(limiter.tryAcquire("b", "ada"), 0);
  });

  it("allows attempts again after the window", () => {
    limiter.tryAcquire("a", "ada");
    limiter.tryAcquire("a", "ada");
    now = 10_000;
    assert.equal(limiter.tryAcquire("a", "ada"), 0);
  });

  it("counts attempts for every username together", () => {
    limiter.tryAcquire("a", "ada");
    limiter.tryAcquire("a", "bob");
    assert.equal(limiter.tryAcquire("a", "cat"), 10);
  });

  it("clears an address's attempts for a username, in any case", () => {
    limiter.tryAcquire("a", "ada");
    limiter.tryAcquire("a", "ada");
    limiter.clear("a", "ADA");
    assert.equal(limiter.tryAcquire("a", "ada"), 0);
  });

  it("keeps the attempts for other usernames when one is cleared", () => {
    limiter.tryAcquire("a", "ada");
    limiter.tryAcquire("a", "bob");
    limiter.clear("a", "bob");
    assert.equal(limiter.tryAcquire("a", "ada"), 0);
    assert.equal(limiter.tryAcquire("a", "ada"), 10);
  });

  it("waits only until the oldest attempt leaves the window", () => {
    limiter.tryAcquire("a", "ada");
    now = 4_000;
    limiter.tryAcquire("a", "ada");
    assert.equal(limiter.tryAcquire("a", "ada"), 6);
    now = 10_000;
    assert.equal(limiter.tryAcquire("a", "ada"), 0);
    assert.equal(limiter.tryAcquire("a", "ada"), 4);
  });

  it("forgets addresses with no recent attempts", () => {
    limiter.tryAcquire("a", "ada");
    limiter.tryAcquire("b", "ada");
    now = 10_000;
    limiter.tryAcquire("c", "ada");
    assert.equal(limiter.trackedAddresses, 1);
  });
});
