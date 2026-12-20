import { assert } from "chai";
import { REDACTED, redactSensitiveFields } from "../redactSensitiveFields";

describe("redactSensitiveFields", () => {
  it("replaces password, token and key fields at any depth", () => {
    const body = {
      username: "admin",
      password: "hunter2",
      token: "jwt",
      wifi: { apPassword: "a", hotspotPassword: "b", ssid: "greenhouse" },
      subcontrollers: [{ key: "shared", name: "bench" }],
      apiKey: "k",
      api_key: "k",
      clientSecret: "s",
      appriseUrl: "pover://user@token",
      apprise_url: "pover://user@token",
      "notifications.heartbeat_url": "https://hc-ping.com/check",
    };

    assert.deepEqual(redactSensitiveFields(body), {
      username: "admin",
      password: REDACTED,
      token: REDACTED,
      wifi: { apPassword: REDACTED, hotspotPassword: REDACTED, ssid: "greenhouse" },
      subcontrollers: [{ key: REDACTED, name: "bench" }],
      apiKey: REDACTED,
      api_key: REDACTED,
      clientSecret: REDACTED,
      appriseUrl: REDACTED,
      apprise_url: REDACTED,
      "notifications.heartbeat_url": REDACTED,
    });
  });

  it("leaves fields that only contain the word key alone", () => {
    assert.deepEqual(redactSensitiveFields({ keyboard: 1, monkey: 2 }), { keyboard: 1, monkey: 2 });
  });

  it("leaves other URL fields alone", () => {
    assert.deepEqual(redactSensitiveFields({ streamUrl: "http://camera" }), {
      streamUrl: "http://camera",
    });
  });

  it("does not change the original value", () => {
    const body = { password: "hunter2" };

    redactSensitiveFields(body);

    assert.equal(body.password, "hunter2");
  });

  it("returns values that are not objects unchanged", () => {
    assert.isUndefined(redactSensitiveFields(undefined));
    assert.isNull(redactSensitiveFields(null));
    assert.equal(redactSensitiveFields("password"), "password");
    assert.equal(redactSensitiveFields(3), 3);
  });
});
