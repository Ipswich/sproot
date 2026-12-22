import { assert } from "chai";
import { readAuthenticationConfig } from "../AuthenticationConfig";

describe("readAuthenticationConfig", () => {
  it("is off with a 3 day session when nothing is set", () => {
    assert.deepEqual(readAuthenticationConfig({}), {
      enabled: false,
      sessionDurationMs: 259_200_000,
    });
  });

  it("is on only for true, in any case", () => {
    assert.isTrue(readAuthenticationConfig({ AUTHENTICATION_ENABLED: "True" }).enabled);
    assert.isFalse(readAuthenticationConfig({ AUTHENTICATION_ENABLED: "false" }).enabled);
  });

  it("reads the session duration", () => {
    assert.equal(readAuthenticationConfig({ SESSION_DURATION_MS: "5000" }).sessionDurationMs, 5000);
  });

  for (const value of ["3d", "0", "-1", "1.5"]) {
    it(`rejects a session duration of ${value}`, () => {
      assert.throws(
        () => readAuthenticationConfig({ SESSION_DURATION_MS: value }),
        `Invalid SESSION_DURATION_MS value: ${value}`,
      );
    });
  }
});
