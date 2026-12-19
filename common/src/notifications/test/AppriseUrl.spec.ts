import { assert } from "chai";
import { APPRISE_URL_MAX_LENGTH, maskAppriseUrl, validateAppriseUrl } from "../AppriseUrl";

describe("AppriseUrl.ts", function () {
  describe("validateAppriseUrl", function () {
    it("accepts any scheme and returns it in lower case", function () {
      assert.deepEqual(validateAppriseUrl("pover://user@token"), { valid: true, scheme: "pover" });
      assert.deepEqual(validateAppriseUrl("NTFYS://ntfy.sh/topic"), {
        valid: true,
        scheme: "ntfys",
      });
      assert.deepEqual(validateAppriseUrl("kodi://user:pass@kodi.local"), {
        valid: true,
        scheme: "kodi",
      });
      assert.deepEqual(validateAppriseUrl("twilio://sid:token@15551234567/15557654321"), {
        valid: true,
        scheme: "twilio",
      });
    });

    it("accepts URLs that carry another URL in a query parameter", function () {
      for (const value of [
        "ntfys://ntfy.sh/topic?click=https://sproot.local&avatar_url=https://example.com/a.png",
        "json://homeassistant.local:8123/api/webhook/x?url=http://other",
      ]) {
        assert.isTrue(validateAppriseUrl(value).valid, value);
      }
    });

    it("accepts commas and semicolons that do not start another URL", function () {
      assert.isTrue(
        validateAppriseUrl("mailtos://user:pass@mail.example.com?to=a@x.com,b@x.com").valid,
      );
      assert.isTrue(
        validateAppriseUrl("twilio://sid:token@15551234567/15557654321;15559876543").valid,
      );
    });

    it("rejects missing or empty values", function () {
      for (const value of [undefined, null, 42, "", "   "]) {
        assert.deepEqual(validateAppriseUrl(value), {
          valid: false,
          error: "Apprise URL is required.",
        });
      }
    });

    it("rejects values that are too long", function () {
      const result = validateAppriseUrl(`ntfy://${"a".repeat(APPRISE_URL_MAX_LENGTH)}`);
      assert.isFalse(result.valid);
      assert.include((result as { error: string }).error, "at most");
    });

    it("rejects values that are not a URL or contain whitespace", function () {
      for (const value of [
        "not a url",
        "pover:/user@token",
        "pover://user@token extra",
        "pover://user@token ntfy://topic",
        "://x",
        `${"a".repeat(33)}://host`,
      ]) {
        const result = validateAppriseUrl(value);
        assert.isFalse(result.valid, value);
        assert.include((result as { error: string }).error, "scheme://");
      }
    });

    it("rejects a value holding a second URL after a comma or semicolon, without repeating it", function () {
      for (const value of [
        "pover://user@secret,ntfy://topic",
        "pover://user@secret;ntfy://topic",
        "pover://user@secret,,;ntfys://topic",
      ]) {
        const result = validateAppriseUrl(value);
        assert.deepEqual(
          result,
          { valid: false, error: "Apprise URL must contain exactly one URL." },
          value,
        );
        assert.notInclude((result as { error: string }).error, "secret");
      }
    });
  });

  describe("maskAppriseUrl", function () {
    it("keeps only the scheme", function () {
      assert.equal(maskAppriseUrl("pover"), "pover://•••");
    });
  });
});
