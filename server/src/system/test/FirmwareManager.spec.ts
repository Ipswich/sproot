import { assert } from "chai";
import { readFileSync } from "fs";
import { ESP32_FIRMWARE_PATH } from "@sproot/common/utility/Constants";
import { FirmwareManager } from "../FirmwareManager";

describe("FirmwareManager.ts tests", function () {
  describe("readESP32FirmwareAsync", function () {
    it("reads the published firmware image whole", async function () {
      const image = await FirmwareManager.ESP32.readESP32FirmwareAsync();
      assert.isTrue(image.equals(readFileSync(ESP32_FIRMWARE_PATH)));
      assert.isAbove(image.length, 0);
    });
  });
});
