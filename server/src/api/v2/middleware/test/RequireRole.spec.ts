import { assert } from "chai";
import express from "express";
import request from "supertest";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { requireRole, requireRoles } from "../RequireRole";

describe("RequireRole", () => {
  function createApp(guard: express.RequestHandler, role: string | null, enabled = true) {
    const app = express();
    app.set(DI_KEYS.AuthenticationService, { enabled });
    app.use((_req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (role) {
        res.locals["user"] = { role };
      }
      next();
    });
    app.use(guard, (_req: express.Request, res: express.Response) => {
      res.status(204).end();
    });
    return app;
  }

  it("lets the role and those above it through", async () => {
    await request(createApp(requireRole("operator"), "operator"))
      .get("/")
      .expect(204);
    await request(createApp(requireRole("operator"), "admin"))
      .post("/")
      .expect(204);
  });

  it("rejects a role below it and names the one needed", async () => {
    const response = await request(createApp(requireRole("operator"), "viewer"))
      .get("/")
      .expect(403);
    assert.deepEqual(response.body.error.details, ["This needs the operator role."]);
  });

  it("uses separate roles for reading and writing", async () => {
    const app = createApp(requireRoles({ read: "viewer", write: "admin" }), "operator");
    await request(app).get("/").expect(204);
    await request(app).head("/").expect(204);
    for (const method of ["post", "put", "patch", "delete"] as const) {
      await request(app)[method]("/").expect(403);
    }
  });

  it("rejects a request without a user, or with an unknown role", async () => {
    await request(createApp(requireRole("viewer"), null))
      .get("/")
      .expect(403);
    await request(createApp(requireRole("viewer"), "root"))
      .get("/")
      .expect(403);
  });

  it("lets everyone through while authentication is off", async () => {
    await request(createApp(requireRole("admin"), null, false))
      .post("/")
      .expect(204);
  });
});
