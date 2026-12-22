import { assert } from "chai";
import cookieParser from "cookie-parser";
import express from "express";
import * as sinon from "sinon";
import request from "supertest";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { authenticateMiddleware } from "../Authenticate";

const USER = { id: 1, username: "ada", email: null, role: "admin" };

describe("authenticateMiddleware", () => {
  let service: {
    enabled: boolean;
    getSessionAsync: sinon.SinonStub;
    extendIfDueAsync: sinon.SinonStub;
  };
  let app: express.Express;

  beforeEach(() => {
    service = {
      enabled: true,
      getSessionAsync: sinon.stub().resolves({ user: USER, expiresAt: new Date() }),
      extendIfDueAsync: sinon.stub().resolves(null),
    };
    app = express();
    app.set("trust proxy", "loopback");
    app.set(DI_KEYS.AuthenticationService, service);
    app.set(DI_KEYS.Logger, { error: sinon.stub() });
    app.use(cookieParser());
    app.use(authenticateMiddleware);
    app.use((_req: express.Request, res: express.Response) => {
      res.json({ user: res.locals["user"] ?? null });
    });
  });

  it("lets every request through while authentication is off", async () => {
    service.enabled = false;
    const response = await request(app).post("/").expect(200);
    assert.isNull(response.body.user);
    assert.isTrue(service.getSessionAsync.notCalled);
  });

  it("rejects a request without a token", async () => {
    const response = await request(app).get("/").expect(401);
    assert.deepEqual(response.body.error.details, ["Not logged in."]);
  });

  it("rejects an unknown or expired token", async () => {
    service.getSessionAsync.resolves(null);
    await request(app).get("/").set("Authorization", "Bearer abc").expect(401);
  });

  it("does not fall back to the cookie when the bearer token is malformed", async () => {
    await request(app)
      .get("/")
      .set("Authorization", "Bearer")
      .set("Cookie", "sproot_session=abc")
      .expect(401);
  });

  it("uses the cookie when a proxy adds its own Basic credentials", async () => {
    const withBoth = (test: request.Test) =>
      test.set("Authorization", "Basic abc").set("Cookie", "sproot_session=abc");
    await withBoth(request(app).get("/")).expect(200);
    await withBoth(request(app).post("/")).expect(403);
    await withBoth(request(app).post("/")).set("X-Sproot-Request", "1").expect(200);
  });

  it("accepts a bearer token for changes without the request header, and never extends it", async () => {
    const response = await request(app).post("/").set("Authorization", "Bearer abc").expect(200);
    assert.deepEqual(response.body.user, USER);
    assert.isTrue(service.getSessionAsync.calledOnceWith("abc"));
    assert.isTrue(service.extendIfDueAsync.notCalled);
  });

  it("needs the request header for changes made with the cookie", async () => {
    await request(app).get("/").set("Cookie", "sproot_session=abc").expect(200);
    await request(app).post("/").set("Cookie", "sproot_session=abc").expect(403);
    await request(app)
      .post("/")
      .set("Cookie", "sproot_session=abc")
      .set("X-Sproot-Request", "1")
      .expect(200);
  });

  it("sends the cookie again when it extends the session", async () => {
    service.extendIfDueAsync.resolves(new Date("2099-01-01T00:00:00Z"));
    const response = await request(app).get("/").set("Cookie", "sproot_session=abc").expect(200);
    const cookie = response.headers["set-cookie"]![0]!;
    assert.match(cookie, /^sproot_session=abc; Path=\/; Expires=Thu, 01 Jan 2099/);
    assert.include(cookie, "HttpOnly; SameSite=Strict");
  });

  it("reads only the Secure cookie over HTTPS", async () => {
    const get = (cookie: string) =>
      request(app).get("/").set("X-Forwarded-Proto", "https").set("Cookie", cookie);
    await get("sproot_session=abc").expect(401);
    await get("__Host-sproot_session=abc").expect(200);
  });

  it("returns 503 when the session cannot be checked", async () => {
    service.getSessionAsync.rejects(new Error("secret host name"));
    const response = await request(app).get("/").set("Authorization", "Bearer abc").expect(503);
    assert.deepEqual(response.body.error.details, ["Could not check the session."]);
  });
});
