import { spawnSync } from "node:child_process";
import { assert } from "chai";

describe("generated API types", () => {
  it("match the API spec", function () {
    this.timeout(30000);
    const { status, stderr } = spawnSync(
      process.execPath,
      ["scripts/generate-api-types.mjs", "--check"],
      { encoding: "utf8" },
    );

    assert.equal(status, 0, stderr);
  });
});
