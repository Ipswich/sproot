import { assert } from "chai";
import sinon from "sinon";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";
import { Readable } from "node:stream";

import subcontrollersRouter, { publicFirmwareRouter } from "../SubcontrollersRouter";
import { authorize } from "../../middleware/Authorize";
import { FirmwareManager } from "../../../../system/FirmwareManager";

describe("SubcontrollersRouter.ts tests", function () {
  afterEach(() => sinon.restore());

  function createApp() {
    const app = express();
    app.use(cookieParser());
    app.use((_req, res, next) => {
      res.locals["defaultProperties"] = {};
      next();
    });
    app.use("/api/v2/subcontrollers", publicFirmwareRouter);
    app.use("/api/v2/subcontrollers", authorize("true", "secret"), subcontrollersRouter);
    return app;
  }

  it("serves the firmware binary without authentication, for devices updating over the network", async function () {
    const firmware = Buffer.from("firmware");
    sinon
      .stub(FirmwareManager.ESP32, "getESP32FirmwareBinaryAsync")
      .resolves({ stream: Readable.from([firmware]) as never, size: firmware.length });

    const response = await request(createApp())
      .get("/api/v2/subcontrollers/firmware/esp32/binary")
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);
    assert.deepEqual(response.body, firmware);
  });

  it("keeps every other firmware route behind authentication", async function () {
    const app = createApp();
    for (const path of [
      "/api/v2/subcontrollers/firmware/esp32/manifest",
      "/api/v2/subcontrollers/firmware/esp32/bootloader",
      "/api/v2/subcontrollers/firmware/esp32/ota-update/1",
    ]) {
      await request(app).get(path).expect(401);
    }
    await request(app).post("/api/v2/subcontrollers/firmware/esp32/ota-update/1").expect(401);
  });
});
