import { assert } from "chai";
import { PassThrough, Readable, Writable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { RateLimitStream } from "../RateLimitStream";

describe("RateLimitStream", () => {
  it("passes data through unchanged", async () => {
    const chunks = [Buffer.from("first"), Buffer.from([0, 255, 10]), Buffer.from("last")];
    const limited = Readable.from(chunks).pipe(new RateLimitStream(1024 * 1024));

    assert.deepEqual(await buffer(limited), Buffer.concat(chunks));
  });

  it("holds data to the given rate", async () => {
    const chunks = Array.from({ length: 10 }, () => Buffer.alloc(1000));
    const startedAt = performance.now();

    await buffer(Readable.from(chunks).pipe(new RateLimitStream(50_000)));

    // 10,000 bytes at 50,000 bytes a second take 200ms. Timers may fire a millisecond early.
    assert.isAtLeast(performance.now() - startedAt, 190);
  });

  it("slows its source down instead of buffering everything", async () => {
    let produced = 0;
    const source = new Readable({
      read() {
        produced += 1;
        this.push(Buffer.alloc(64 * 1024));
      },
    });
    const limited = source.pipe(new RateLimitStream(64 * 1024));
    limited.resume();

    await new Promise((resolve) => setTimeout(resolve, 50));
    source.destroy();
    limited.destroy();

    assert.isBelow(produced, 10);
  });

  it("stops waiting when the destination fails", async () => {
    const source = new PassThrough();
    const limited = new RateLimitStream(1);
    const destination = new Writable({ write: (_chunk, _encoding, callback) => callback() });
    const finished = pipeline(source, limited, destination);
    source.write(Buffer.alloc(1000));
    setImmediate(() => destination.destroy(new Error("disk full")));

    let error: unknown;
    await finished.catch((e) => (error = e));

    assert.equal((error as Error).message, "disk full");
    assert.isTrue(limited.destroyed);
  });

  it("rejects a rate that is not positive", () => {
    for (const rate of [0, -1, NaN]) {
      assert.throws(() => new RateLimitStream(rate), RangeError);
    }
  });
});
