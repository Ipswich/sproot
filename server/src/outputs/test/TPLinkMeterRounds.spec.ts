import { assert } from "chai";
import type { TPLinkConnection } from "../TPLinkConnection";
import { TPLinkMeterRounds } from "../TPLinkMeterRounds";

describe("TPLinkMeterRounds.ts tests", function () {
  let connection: { isSilent: boolean };
  let unanswered: Set<number>;
  let reads: number[];
  let rounds: TPLinkMeterRounds;

  const plugs = [1, 2, 3].map((id) => ({
    id,
    readPowerAsync: async () => {
      reads.push(id);
      connection.isSilent = unanswered.has(id);
      return !connection.isSilent;
    },
  }));

  beforeEach(() => {
    connection = { isSilent: false };
    unanswered = new Set();
    reads = [];
    rounds = new TPLinkMeterRounds(connection as TPLinkConnection);
  });

  const runAsync = async (count: number) => {
    reads = [];
    for (let round = 0; round < count; round++) {
      await rounds.runAsync(plugs);
    }
    return reads;
  };

  it("reads every plug in each round", async function () {
    assert.deepEqual(await runAsync(2), [1, 2, 3, 1, 2, 3]);
  });

  it("continues after the plug that did not answer", async function () {
    unanswered.add(2);
    assert.deepEqual(await runAsync(2), [1, 2, 3, 1, 2]);
  });

  it("reads one plug every sixth round after three rounds without an answer", async function () {
    unanswered = new Set([1, 2, 3]);
    assert.deepEqual(await runAsync(3), [1, 2, 3]);
    assert.deepEqual(await runAsync(12), [1, 2]);
  });

  it("reads every plug again as soon as the device answers", async function () {
    unanswered = new Set([1, 2, 3]);
    await runAsync(4);

    unanswered.clear();
    connection.isSilent = false;

    assert.lengthOf(await runAsync(2), 6);
  });

  it("does not slow down while part of the plugs answer", async function () {
    unanswered.add(1);
    await runAsync(10);
    assert.isNotEmpty(await runAsync(1));
  });

  it("goes on when the plug it stopped at is gone", async function () {
    unanswered.add(2);
    await runAsync(1);
    reads = [];
    await rounds.runAsync([plugs[0]!, plugs[2]!]);
    assert.deepEqual(reads, [1, 3]);
  });
});
