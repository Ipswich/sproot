import { assert } from "chai";
import { readAuthenticationConfig } from "../AuthenticationConfig";

describe("readAuthenticationConfig", () => {
  it("is off with a 3 day session when nothing is set", () => {
    assert.deepEqual(readAuthenticationConfig({}), {
      enabled: false,
      sessionDurationMs: 259_200_000,
    });
  });

  it("reads whether it is on, in any case", () => {
    for (const value of ["true", "True", " true "]) {
      assert.isTrue(readAuthenticationConfig({ AUTHENTICATION_ENABLED: value }).enabled);
    }
    for (const value of ["false", "FALSE", ""]) {
      assert.isFalse(readAuthenticationConfig({ AUTHENTICATION_ENABLED: value }).enabled);
    }
  });

  for (const value of ["yes", "1", "on", "ture"]) {
    it(`rejects ${value} instead of leaving authentication off`, () => {
      assert.throws(
        () => readAuthenticationConfig({ AUTHENTICATION_ENABLED: value }),
        `Invalid AUTHENTICATION_ENABLED value: ${value}`,
      );
    });
  }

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
