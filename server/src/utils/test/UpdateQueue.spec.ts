import { assert } from "chai";
import * as sinon from "sinon";
import { UpdateQueue } from "../UpdateQueue";

describe("UpdateQueue", function () {
  function createBlockedUpdate() {
    let finish!: () => void;
    const update = sinon.stub().resolves();
    update.onFirstCall().returns(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    return { update, finish: () => finish() };
  }
  const settleAsync = () => new Promise((resolve) => setImmediate(resolve));

  it("shares one following update between requests made during an update", async function () {
    const { update, finish } = createBlockedUpdate();
    const queue = new UpdateQueue(update);

    const first = queue.requestAsync();
    await settleAsync();
    const others = [queue.requestAsync(), queue.requestAsync()];
    await settleAsync();
    assert.equal(update.callCount, 1);

    finish();
    await Promise.all([first, ...others]);
    assert.equal(update.callCount, 2);
  });

  it("rejects a failed request and still runs the next one", async function () {
    const failure = new Error("connection lost");
    const update = sinon.stub().resolves();
    update.onFirstCall().rejects(failure);
    const queue = new UpdateQueue(update);

    const thrown = await queue.requestAsync().catch((error: unknown) => error);
    await queue.requestAsync();

    assert.equal(thrown, failure);
    assert.equal(update.callCount, 2);
  });

  it("waits for the update in progress when closed, and starts no more", async function () {
    const { update, finish } = createBlockedUpdate();
    const queue = new UpdateQueue(update);
    const first = queue.requestAsync();
    await settleAsync();
    const waiting = queue.requestAsync();
    let closed = false;

    const closing = queue.closeAsync().then(() => {
      closed = true;
    });
    await settleAsync();
    assert.isFalse(closed);

    finish();
    await Promise.all([first, waiting, closing, queue.requestAsync()]);
    assert.equal(update.callCount, 1);
  });
});
