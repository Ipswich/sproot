import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

import subcontrollersRouter from "../SubcontrollersRouter";
import { authorize } from "../../middleware/Authorize";

describe("SubcontrollersRouter.ts tests", function () {
  it("keeps every firmware route behind authentication", async function () {
    const app = express();
    app.use(cookieParser());
    app.use("/api/v2/subcontrollers", authorize("true", "secret"), subcontrollersRouter);
    for (const path of [
      "/api/v2/subcontrollers/firmware/esp32/manifest",
      "/api/v2/subcontrollers/firmware/esp32/binary",
      "/api/v2/subcontrollers/firmware/esp32/bootloader",
      "/api/v2/subcontrollers/firmware/esp32/ota-update/1",
    ]) {
      await request(app).get(path).expect(401);
    }
    await request(app).post("/api/v2/subcontrollers/firmware/esp32/ota-update/1").expect(401);
  });
});
