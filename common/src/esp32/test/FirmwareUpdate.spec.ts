import { assert } from "chai";

import { isNewerFirmwareVersion, parseFirmwareVersion } from "../FirmwareUpdate";

describe("FirmwareUpdate.ts tests", function () {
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
