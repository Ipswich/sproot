import { assert } from "chai";
import { hashPasswordAsync, verifyPasswordAsync } from "../Passwords";

describe("Passwords", function () {
  this.timeout(10_000);

  it("accepts the right password and rejects a wrong one", async () => {
    const hash = await hashPasswordAsync("tomato");

    assert.notInclude(hash, "tomato");
    assert.isTrue(await verifyPasswordAsync("tomato", hash));
    assert.isFalse(await verifyPasswordAsync("potato", hash));
  });

  it("rejects any password when there is no hash", async () => {
    assert.isFalse(await verifyPasswordAsync("tomato", undefined));
  });
});
