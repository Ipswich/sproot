import { assert } from "chai";
import { settleAllAsync } from "../settleAll";

describe("settleAllAsync", () => {
  it("resolves when every promise resolves, or when there are none", async () => {
    await settleAllAsync([Promise.resolve(1), Promise.resolve(2)], "Could not save");
    await settleAllAsync([], "Could not save");
  });

  it("waits for the rest before it throws, with the first failure as the cause", async () => {
    const cause = new Error("connection lost");
    let finished = false;
    const slow = new Promise<void>((resolve) =>
      setImmediate(() => {
        finished = true;
        resolve();
      }),
    );

    let thrown: unknown;
    try {
      await settleAllAsync([Promise.reject(cause), slow], "Could not save");
    } catch (error) {
      thrown = error;
    }

    assert.instanceOf(thrown, Error);
    assert.equal(thrown.message, "Could not save (1 of 2 failed)");
    assert.equal(thrown.cause, cause);
    assert.isTrue(finished);
  });
});
