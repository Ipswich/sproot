import { assert } from "chai";
import express from "express";
import request from "supertest";
import { tooManyRequests } from "../ResponseHelpers";

describe("tooManyRequests", () => {
  for (const [seconds, wait] of [
    [1, "1 minute"],
    [60, "1 minute"],
    [61, "2 minutes"],
    [300, "5 minutes"],
  ] as const) {
    it(`rounds ${seconds} seconds up to ${wait}`, async () => {
      const app = express();
      app.use((req: express.Request, res: express.Response) => {
        res.status(429).json(tooManyRequests(req, res, "Too many attempts.", seconds));
      });
      const response = await request(app).get("/").expect(429);
      assert.equal(response.headers["retry-after"], String(seconds));
      assert.deepEqual(response.body.error.details, [`Too many attempts. Try again in ${wait}.`]);
    });
  }
});
