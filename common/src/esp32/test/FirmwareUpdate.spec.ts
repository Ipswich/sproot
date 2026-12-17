import { assert } from "chai";

import {
  isNewerFirmwareVersion,
  parseFirmwareManifest,
  parseFirmwareVersion,
} from "../FirmwareUpdate";
import { MAX_FIRMWARE_BYTES } from "../ProtocolValidation";

const SHA256 = "f86d97e3b92b8503922fa3ae000f2395d4aee8369d234f7e4f43139e5377cfcd";
const VALID = {
  version: "v0.0.6",
  path: "/api/v2/subcontrollers/firmware/esp32/binary",
  size: 1092288,
  sha256: SHA256,
};

describe("FirmwareUpdate.ts tests", function () {
  describe("parseFirmwareManifest", function () {
    it("accepts a complete manifest", function () {
      const parsed = parseFirmwareManifest({ ...VALID, extra: true });
      assert.isTrue(parsed.valid);
      assert.deepEqual(parsed.valid && parsed.manifest, VALID);
    });

    it("accepts an upper case sha256 and the largest app slot", function () {
      assert.isTrue(
        parseFirmwareManifest({ ...VALID, sha256: SHA256.toUpperCase(), size: MAX_FIRMWARE_BYTES })
          .valid,
      );
    });

    it("rejects something that is not an object", function () {
      for (const value of [null, "manifest", 1, [VALID]]) {
        const parsed = parseFirmwareManifest(value);
        assert.isFalse(parsed.valid);
        assert.equal(!parsed.valid && parsed.message, "the manifest is not a JSON object");
      }
    });

    it("rejects a missing or malformed version", function () {
      for (const version of [undefined, "", "latest", "v1.2", 6]) {
        const parsed = parseFirmwareManifest({ ...VALID, version });
        assert.isFalse(parsed.valid, String(version));
        assert.equal(!parsed.valid && parsed.message, "version must look like v1.2.3");
      }
    });

    it("rejects a missing or malformed path", function () {
      for (const path of [undefined, "", "firmware.bin", "http://other/firmware.bin", "/a b"]) {
        const parsed = parseFirmwareManifest({ ...VALID, path });
        assert.isFalse(parsed.valid, String(path));
        assert.equal(
          !parsed.valid && parsed.message,
          "path must start with / and contain no spaces",
        );
      }
    });

    it("rejects a missing or out of range size", function () {
      for (const size of [undefined, 0, -1, 1.5, "1092288", MAX_FIRMWARE_BYTES + 1]) {
        const parsed = parseFirmwareManifest({ ...VALID, size });
        assert.isFalse(parsed.valid, String(size));
        assert.match(!parsed.valid ? parsed.message : "", /^size must be an integer/);
      }
    });

    it("rejects a missing or malformed sha256", function () {
      for (const sha256 of [undefined, "", SHA256.slice(1), `${SHA256}0`, `${SHA256.slice(1)}g`]) {
        const parsed = parseFirmwareManifest({ ...VALID, sha256 });
        assert.isFalse(parsed.valid, String(sha256));
        assert.equal(!parsed.valid && parsed.message, "sha256 must be 64 hex characters");
      }
    });
  });

  describe("parseFirmwareVersion", function () {
    it("parses versions with or without a v", function () {
      assert.deepEqual(parseFirmwareVersion("v0.0.6"), [0, 0, 6]);
      assert.deepEqual(parseFirmwareVersion("1.20.3"), [1, 20, 3]);
      assert.deepEqual(parseFirmwareVersion(" V2.0.0 "), [2, 0, 0]);
    });

    it("returns null for anything else", function () {
      for (const version of ["", "v1", "v1.2", "v1.2.3.4", "1.2.x", "latest"]) {
        assert.isNull(parseFirmwareVersion(version), version);
      }
    });
  });

  describe("isNewerFirmwareVersion", function () {
    it("compares each part as a number", function () {
      assert.isTrue(isNewerFirmwareVersion("v0.0.6", "v0.0.5"));
      assert.isTrue(isNewerFirmwareVersion("v0.0.10", "v0.0.9"));
      assert.isTrue(isNewerFirmwareVersion("v0.2.0", "v0.1.9"));
      assert.isTrue(isNewerFirmwareVersion("v2.0.0", "1.99.99"));
    });

    it("is false for the same or an older version", function () {
      assert.isFalse(isNewerFirmwareVersion("v0.0.5", "v0.0.5"));
      assert.isFalse(isNewerFirmwareVersion("0.0.5", "v0.0.5"));
      assert.isFalse(isNewerFirmwareVersion("v0.0.4", "v0.0.5"));
    });

    it("is false when either version does not parse", function () {
      assert.isFalse(isNewerFirmwareVersion("latest", "v0.0.5"));
      assert.isFalse(isNewerFirmwareVersion("v0.0.6", "unknown"));
    });
  });
});
