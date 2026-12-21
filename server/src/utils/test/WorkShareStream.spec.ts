import { assert } from "chai";
import * as sinon from "sinon";
import { PassThrough, Readable, Writable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { WorkShareStream } from "../WorkShareStream";

describe("WorkShareStream", () => {
  let clock: sinon.SinonFakeTimers;

  beforeEach(() => {
    clock = sinon.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  });

  afterEach(() => {
    clock.restore();
  });

  /** Lets the stream handle what was written to it. */
  function settleAsync(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
  }

  function createStream(share: number) {
    const stream = new WorkShareStream(share);
    const received: string[] = [];
    stream.on("data", (chunk: Buffer) => received.push(chunk.toString()));
    return { stream, received };
  }

  it("passes data through unchanged", async () => {
    const chunks = [Buffer.from("first"), Buffer.from([0, 255, 10]), Buffer.from("last")];

    const output = await buffer(Readable.from(chunks).pipe(new WorkShareStream(0.25)));

    assert.deepEqual(output, Buffer.concat(chunks));
  });

  it("rests in proportion to the length of the burst, then starts a new one", async () => {
    const { stream, received } = createStream(0.25);

    clock.tick(999);
    stream.write("a");
    await settleAsync();
    assert.deepEqual(received, ["a"]);

    clock.tick(1001);
    stream.write("b");
    await settleAsync();
    clock.tick(5999);
    await settleAsync();
    assert.deepEqual(received, ["a"]);
    clock.tick(1);
    await settleAsync();
    assert.deepEqual(received, ["a", "b"]);

    clock.tick(999);
    stream.write("c");
    await settleAsync();
    assert.deepEqual(received, ["a", "b", "c"]);
  });

  it("limits a rest to 10 seconds", async () => {
    const { stream, received } = createStream(0.25);

    clock.tick(60_000);
    stream.write("a");
    await settleAsync();
    clock.tick(9_999);
    await settleAsync();
    assert.deepEqual(received, []);
    clock.tick(1);
    await settleAsync();

    assert.deepEqual(received, ["a"]);
  });

  it("holds its source back while it rests", async () => {
    let produced = 0;
    const source = new Readable({
      read() {
        produced += 1;
        this.push(Buffer.alloc(64 * 1024));
      },
    });
    const stream = new WorkShareStream(0.25);
    clock.tick(1000);
    source.pipe(stream).resume();

    for (let i = 0; i < 20; i++) {
      await settleAsync();
    }
    source.destroy();
    stream.destroy();

    assert.isBelow(produced, 10);
  });

  it("stops resting when the destination fails", async () => {
    const source = new PassThrough();
    const stream = new WorkShareStream(0.25);
    const destination = new Writable({ write: (_chunk, _encoding, callback) => callback() });
    const finished = pipeline(source, stream, destination);
    clock.tick(1000);
    source.write("a");
    await settleAsync();
    assert.equal(clock.countTimers(), 1);
    destination.destroy(new Error("disk full"));

    let error: unknown;
    await finished.catch((e) => (error = e));

    assert.equal((error as Error).message, "disk full");
    assert.equal(clock.countTimers(), 0);
  });

  it("rejects a share that is not above 0 and at most 1", () => {
    for (const share of [0, -1, 1.1, NaN]) {
      assert.throws(() => new WorkShareStream(share), RangeError);
    }
  });
});
