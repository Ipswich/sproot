import { assert } from "chai";
import { readFileSync } from "fs";
import { ESP32_FIRMWARE_PATH } from "@sproot/common/utility/Constants";
import { FirmwareManager } from "../FirmwareManager";
// import { assert } from "chai";
// import sinon from "sinon";
// import { FirmwareManager } from "../FirmwareManager";
// import winston from "winston";

describe("FirmwareManager.ts tests", function () {
  describe("readESP32FirmwareAsync", function () {
    it("reads the published firmware image whole", async function () {
      const image = await FirmwareManager.ESP32.readESP32FirmwareAsync();
      assert.isTrue(image.equals(readFileSync(ESP32_FIRMWARE_PATH)));
      assert.isAbove(image.length, 0);
    });
  });

  describe("listEspDevicesAsync", function () {
    it("should return a list of ESP devices", async function () {
      // const devices = await FirmwareManager.ESP32.listEspDevicesAsync();
      // if (devices.length !== 0) {
      // await FirmwareManager.ESP32.flashESP32FirmwareAsync(devices[0]!.path, {error: console.log, info: console.log} as winston.Logger);
      // }
      // assert.isArray(devices);
      // Further assertions can be made based on expected device properties
    });
  });
});
