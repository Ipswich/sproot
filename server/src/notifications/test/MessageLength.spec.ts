import { assert } from "chai";
import { maxBodyLengthFor, truncate } from "../MessageLength";

describe("MessageLength.ts", function () {
  it("uses the destination's own limit when it has one", function () {
    assert.equal(maxBodyLengthFor("twilio", 300), 300);
  });

  it("defaults by scheme: SMS, Pushover, then everything else", function () {
    assert.equal(maxBodyLengthFor("twilio", null), 160);
    assert.equal(maxBodyLengthFor("SNS", null), 160);
    assert.equal(maxBodyLengthFor("pover", null), 1024);
    assert.equal(maxBodyLengthFor("ntfy", null), 4000);
  });

  it("truncates with an ellipsis, counting characters rather than code units", function () {
    assert.equal(truncate("short", 10), "short");
    assert.equal(truncate("abcdefghij", 5), "abcd…");
    assert.equal(truncate("🌱🌱🌱🌱", 3), "🌱🌱…");
  });
});
