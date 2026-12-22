import { assert } from "chai";
import express from "express";
import request from "supertest";
import { rejectOtherOrigins } from "../RejectOtherOrigins";

const ORIGIN = "http://other.example";

describe("rejectOtherOrigins", () => {
  const app = express();
  app.use(rejectOtherOrigins);
  app.use((_req: express.Request, res: express.Response) => {
    res.sendStatus(204);
  });

  for (const method of ["post", "put", "patch", "delete"] as const) {
    it(`rejects a ${method} from a browser without the request header`, async () => {
      const response = await request(app)[method]("/").set("Origin", ORIGIN).expect(403);
      assert.deepEqual(response.body.error.details, ["Missing X-Sproot-Request header."]);
    });
  }

  it("rejects a change from a page without an origin of its own", async () => {
    await request(app).post("/").set("Origin", "null").expect(403);
  });

  it("allows changes with the request header or a bearer token", async () => {
    await request(app).post("/").set("Origin", ORIGIN).set("X-Sproot-Request", "1").expect(204);
    await request(app).post("/").set("Origin", ORIGIN).set("Authorization", "Bearer a").expect(204);
  });

  it("rejects a change with Basic credentials, which browsers add by themselves", async () => {
    await request(app).post("/").set("Origin", ORIGIN).set("Authorization", "Basic a").expect(403);
  });

  it("allows reads, and changes from clients that are not browsers", async () => {
    await request(app).get("/").set("Origin", ORIGIN).expect(204);
    await request(app).post("/").expect(204);
  });
});
