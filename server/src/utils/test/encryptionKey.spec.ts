import { assert } from "chai";
import sinon from "sinon";
import { getEncryptionKey } from "../encryptionKey";

describe("encryptionKey.ts tests", () => {
  afterEach(() => sinon.restore());

  function stubEnvironment(environment: NodeJS.ProcessEnv) {
    sinon.stub(process, "env").value(environment);
  }

  it("prefers ENCRYPTION_KEY", () => {
    stubEnvironment({ ENCRYPTION_KEY: "new", JWT_SECRET: "old" });
    assert.equal(getEncryptionKey(), "new");
  });

  it("falls back to JWT_SECRET when ENCRYPTION_KEY is unset or empty", () => {
    stubEnvironment({ JWT_SECRET: "old" });
    assert.equal(getEncryptionKey(), "old");
    sinon.restore();
    stubEnvironment({ ENCRYPTION_KEY: "", JWT_SECRET: "old" });
    assert.equal(getEncryptionKey(), "old");
  });

  it("throws when neither is set", () => {
    stubEnvironment({});
    assert.throws(() => getEncryptionKey(), "ENCRYPTION_KEY is not set.");
  });
});
