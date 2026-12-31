import { assert } from "chai";
import express from "express";
import request from "supertest";
import { checkResponses } from "../../../test/responseChecks";
import { validateRequest } from "../RequestValidation";

describe("checkResponses", () => {
  async function mismatchesOf(data: unknown): Promise<string[]> {
    const app = express();
    app.use(validateRequest);
    app.get("/api/v2/ping", (_req, res) => {
      res.json({ statusCode: 200, timestamp: "now", requestId: "1", content: { data } });
    });
    const { checkedApp, mismatches } = checkResponses(app);
    await request(checkedApp).get("/api/v2/ping").expect(200);
    return [...mismatches];
  }

  it("reports a response that differs from the spec when the app validates requests", async () => {
    assert.deepEqual(await mismatchesOf(5), [
      "GET /api/v2/ping: /response/content/data must be string",
    ]);
  });

  it("reports nothing for a response that matches", async () => {
    assert.deepEqual(await mismatchesOf("pong"), []);
  });
});
