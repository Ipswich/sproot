import { assert } from "chai";
import cookieParser from "cookie-parser";
import express from "express";
import * as sinon from "sinon";
import request from "supertest";
import { LoginRateLimiter } from "../../../../authentication/LoginRateLimiter";
import { LOGIN_ATTEMPTS_METRIC, LOGIN_OUTCOME_ATTRIBUTE } from "../../../../telemetry/Metrics";
import { InMemoryTelemetry } from "../../../../telemetry/test/InMemoryTelemetry";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import authenticationRouter from "../AuthenticationRouter";

const USER = { id: 1, username: "ada", email: null, role: "admin" };
const EXPIRES_AT = new Date("2099-01-01T00:00:00.000Z");
const CREDENTIALS = { username: "ada", password: "tomato" };

describe("AuthenticationRouter", () => {
  let service: {
    enabled: boolean;
    loginAsync: sinon.SinonStub;
    logoutAsync: sinon.SinonStub;
    getSessionAsync: sinon.SinonStub;
    getOnlyUsernameAsync: sinon.SinonStub;
  };
  let app: express.Express;

  beforeEach(() => {
    service = {
      enabled: true,
      loginAsync: sinon.stub().resolves({ token: "abc", user: USER, expiresAt: EXPIRES_AT }),
      logoutAsync: sinon.stub().resolves(),
      getSessionAsync: sinon.stub().resolves({ user: USER, expiresAt: EXPIRES_AT }),
      getOnlyUsernameAsync: sinon.stub().resolves(null),
    };
    app = express();
    app.set("trust proxy", "loopback");
    app.set(DI_KEYS.AuthenticationService, service);
    app.set(DI_KEYS.LoginRateLimiter, new LoginRateLimiter(2, 60_000));
    app.set(DI_KEYS.Logger, { info: sinon.stub(), warn: sinon.stub(), error: sinon.stub() });
    app.use(cookieParser());
    app.use(express.json());
    app.use(authenticationRouter);
  });

  describe("POST /login", () => {
    it("sets the cookie and keeps the token out of the body", async () => {
      const response = await request(app).post("/login").send(CREDENTIALS).expect(200);
      assert.deepEqual(response.body.content.data, { user: USER });
      const cookie = response.headers["set-cookie"]![0]!;
      assert.match(cookie, /^sproot_session=abc; Path=\/; Expires=/);
      assert.include(cookie, "HttpOnly; SameSite=Strict");
      assert.notInclude(cookie, "Secure");
    });

    it("sets a Secure cookie over HTTPS", async () => {
      const response = await request(app)
        .post("/login")
        .set("X-Forwarded-Proto", "https")
        .send(CREDENTIALS)
        .expect(200);
      const cookie = response.headers["set-cookie"]![0]!;
      assert.match(cookie, /^__Host-sproot_session=abc; /);
      assert.include(cookie, "HttpOnly; Secure; SameSite=Strict");
    });
  });

  describe("POST /token", () => {
    it("returns the token without a cookie", async () => {
      const response = await request(app).post("/token").send(CREDENTIALS).expect(200);
      assert.deepEqual(response.body.content.data, {
        token: "abc",
        expiresAt: EXPIRES_AT.toISOString(),
      });
      assert.isUndefined(response.headers["set-cookie"]);
    });
  });

  for (const path of ["/login", "/token"]) {
    describe(`POST ${path} failures`, () => {
      it("returns 501 while authentication is off", async () => {
        service.enabled = false;
        await request(app).post(path).send(CREDENTIALS).expect(501);
      });

      it("returns 400 for missing or non-string credentials", async () => {
        const response = await request(app).post(path).send({ username: {} }).expect(400);
        assert.deepEqual(response.body.error.details, ["Missing username", "Missing password"]);
        await request(app).post(path).expect(400);
      });

      it("logs the only user in with just a password", async () => {
        service.getOnlyUsernameAsync.resolves("ada");
        await request(app).post(path).send({ password: "tomato" }).expect(200);
        assert.isTrue(service.loginAsync.calledOnceWith("ada", "tomato"));

        service.loginAsync.resolves(null);
        const response = await request(app).post(path).send({ password: "potato" }).expect(401);
        assert.deepEqual(response.body.error.details, ["Invalid password."]);
      });

      it("needs a username when there is not exactly one user", async () => {
        const response = await request(app).post(path).send({ password: "tomato" }).expect(400);
        assert.deepEqual(response.body.error.details, ["Missing username"]);
        service.getOnlyUsernameAsync.rejects(new Error("boom"));
        await request(app).post(path).send({ password: "tomato" }).expect(503);
      });

      it("returns 401 for wrong credentials", async () => {
        service.loginAsync.resolves(null);
        const response = await request(app).post(path).send(CREDENTIALS).expect(401);
        assert.deepEqual(response.body.error.details, ["Invalid username or password."]);
        assert.isUndefined(response.headers["set-cookie"]);
      });

      it("returns 429 per client address after too many failures", async () => {
        service.loginAsync.resolves(null);
        const post = (address: string) =>
          request(app).post(path).set("X-Forwarded-For", address).send(CREDENTIALS);
        await post("10.0.0.1").expect(401);
        await post("10.0.0.1").expect(401);
        const response = await post("10.0.0.1").expect(429);
        assert.equal(response.headers["retry-after"], "60");
        assert.deepEqual(response.body.error.details, [
          "Too many login attempts. Try again in 1 minute.",
        ]);
        await post("10.0.0.2").expect(401);
      });

      it("does not count successful logins towards the limit", async () => {
        for (let attempt = 0; attempt < 4; attempt++) {
          await request(app).post(path).send(CREDENTIALS).expect(200);
        }
      });

      it("returns 503 without the cause when the database fails", async () => {
        service.loginAsync.rejects(new Error("secret host name"));
        const response = await request(app).post(path).send(CREDENTIALS).expect(503);
        assert.deepEqual(response.body.error.details, ["Database error."]);
      });
    });
  }

  describe("login telemetry", () => {
    let telemetry: InMemoryTelemetry;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
    });
    afterEach(() => telemetry.unregisterAsync());

    it("counts attempts by outcome and logs who made them, but not the password or the name tried", async () => {
      await request(app).post("/login").send(CREDENTIALS).expect(200);
      service.loginAsync.resolves(null);
      await request(app).post("/login").send(CREDENTIALS).expect(401);
      await request(app).post("/token").send(CREDENTIALS).expect(401);
      await request(app).post("/login").send(CREDENTIALS).expect(429);
      await request(app).post("/login").send({ username: "ada" }).expect(400);

      assert.deepEqual(
        await telemetry.getSumValuesAsync(LOGIN_ATTEMPTS_METRIC, LOGIN_OUTCOME_ATTRIBUTE),
        { success: 1, failure: 2, rate_limited: 1 },
      );
      const logger = app.get(DI_KEYS.Logger) as { info: sinon.SinonStub; warn: sinon.SinonStub };
      const [message, attributes] = logger.info.firstCall.args;
      assert.equal(message, "ada logged in");
      assert.equal(attributes["sproot.account.action"], "login");
      assert.include(attributes["client.address"], "127.0.0.1");
      const failures = logger.warn.args;
      assert.lengthOf(failures, 2);
      assert.equal(failures[0]![1]["sproot.account.action"], "login_failed");
      assert.notMatch(JSON.stringify(failures), /ada|tomato/);
    });
  });

  describe("POST /logout", () => {
    it("ends the session and clears the cookie", async () => {
      const response = await request(app)
        .post("/logout")
        .set("Cookie", "sproot_session=abc")
        .expect(200);
      assert.isTrue(service.logoutAsync.calledOnceWith("abc"));
      assert.match(
        response.headers["set-cookie"]![0]!,
        /^sproot_session=; .*Expires=Thu, 01 Jan 1970/,
      );
    });

    it("succeeds without a session", async () => {
      await request(app).post("/logout").expect(200);
      assert.isTrue(service.logoutAsync.notCalled);
    });

    it("returns 503 when the session cannot be ended", async () => {
      service.logoutAsync.rejects(new Error("boom"));
      await request(app).post("/logout").set("Cookie", "sproot_session=abc").expect(503);
    });
  });

  describe("GET /session", () => {
    const getData = async (cookie = "sproot_session=abc") =>
      (await request(app).get("/session").set("Cookie", cookie).expect(200)).body.content.data;

    it("returns the logged-in user", async () => {
      assert.deepEqual(await getData(), {
        authenticationEnabled: true,
        user: USER,
        passwordOnly: false,
      });
    });

    it("returns no user without a cookie or with an expired one", async () => {
      const loggedOut = { authenticationEnabled: true, user: null, passwordOnly: false };
      assert.deepEqual(await getData("other=1"), loggedOut);
      service.getSessionAsync.resolves(null);
      assert.deepEqual(await getData(), loggedOut);
    });

    it("says when a password is enough, but only to someone logged out", async () => {
      service.getOnlyUsernameAsync.resolves("ada");
      assert.isFalse((await getData()).passwordOnly);
      assert.deepEqual(await getData("other=1"), {
        authenticationEnabled: true,
        user: null,
        passwordOnly: true,
      });
    });

    it("says when authentication is off", async () => {
      service.enabled = false;
      assert.deepEqual(await getData(), {
        authenticationEnabled: false,
        user: null,
        passwordOnly: false,
      });
    });

    it("returns 503 when the session cannot be checked", async () => {
      service.getSessionAsync.rejects(new Error("boom"));
      await request(app).get("/session").set("Cookie", "sproot_session=abc").expect(503);
    });
  });
});
