import { assert } from "chai";
import * as sinon from "sinon";
import { resetAdminAsync } from "../../resetAdmin";

describe("resetAdmin", () => {
  const ENV = { DEFAULT_USER: "ada", DEFAULT_USER_PASSWORD: "tomatoes" };

  it("resets the default user and says what it did, without the password", async () => {
    const users = { resetAdminAsync: sinon.stub() };
    users.resetAdminAsync.onFirstCall().resolves("created");
    users.resetAdminAsync.onSecondCall().resolves("reset");

    const messages = [await resetAdminAsync(users, ENV), await resetAdminAsync(users, ENV)];

    assert.isTrue(users.resetAdminAsync.alwaysCalledWithExactly("ada", "tomatoes"));
    assert.match(messages[0]!, /^Created the admin ada /);
    assert.match(messages[1]!, /^Reset ada /);
    assert.notInclude(messages.join(), "tomatoes");
  });

  it("changes nothing when the default username or password is missing", async () => {
    const users = { resetAdminAsync: sinon.stub() };
    for (const env of [{}, { ...ENV, DEFAULT_USER: "" }, { DEFAULT_USER: "ada" }]) {
      const error = await resetAdminAsync(users, env).then(
        () => null,
        (err: Error) => err,
      );
      assert.equal(error?.message, "DEFAULT_USER and DEFAULT_USER_PASSWORD must both be set.");
    }
    assert.isTrue(users.resetAdminAsync.notCalled);
  });
});
