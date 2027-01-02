import { getServerTimeZone } from "../../utils/serverTimeZone";
import { assert } from "chai";
import express, { Express } from "express";
import { Knex } from "knex";
import request from "supertest";
import winston from "winston";
import { AuthenticationService } from "../../authentication/AuthenticationService";
import { LoginRateLimiter } from "../../authentication/LoginRateLimiter";
import { hashPasswordAsync } from "../../authentication/Passwords";
import { ISprootDB } from "../../database/ISprootDB";
import { registerHttpHandlers } from "../../program";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";
import { app, server } from "../setup";
import { validateMiddlewareValues } from "../utils";

const CREDENTIALS = { username: "auth-spec", password: "tomatoes" };
const ZONES = "/api/v2/device-zones";

/** Serves the shared app's services through a second app that has authentication on. */
function createAuthenticatedApp(): Express {
  const authenticatedApp = express();
  for (const key of Object.values(DI_KEYS)) {
    authenticatedApp.set(key, app.get(key));
  }
  const db = app.get(DI_KEYS.SprootDB) as ISprootDB;
  authenticatedApp.set(
    DI_KEYS.AuthenticationService,
    new AuthenticationService(
      db.users,
      db.userSessions,
      { enabled: true, sessionDurationMs: 60_000 },
      app.get(DI_KEYS.Logger) as winston.Logger,
    ),
  );
  authenticatedApp.set(DI_KEYS.LoginRateLimiter, new LoginRateLimiter(3, 60_000));
  registerHttpHandlers(authenticatedApp);
  return authenticatedApp;
}

describe("Authentication", function () {
  this.timeout(10_000);
  let knex: Knex;
  let userId: number;
  let authenticatedApp: Express;

  before(async () => {
    knex = app.get(DI_KEYS.KnexConnection) as Knex;
    userId = await (app.get(DI_KEYS.SprootDB) as ISprootDB).users.addAsync({
      username: CREDENTIALS.username,
      hash: await hashPasswordAsync(CREDENTIALS.password),
      email: null,
      role: "admin",
    });
  });

  after(async () => {
    await knex("users").where("id", userId).delete();
  });

  beforeEach(() => {
    authenticatedApp = createAuthenticatedApp();
  });

  async function loginAsync(credentials: { username: string; password: string }) {
    const agent = request.agent(authenticatedApp);
    await agent.post("/api/v2/authenticate/login").send(credentials).expect(200);
    return agent;
  }

  describe("while it is off", () => {
    it("refuses to list or change users, who would still exist once it is on", async () => {
      validateMiddlewareValues(await request(server).get("/api/v2/users").expect(501));
      await request(server)
        .post("/api/v2/users")
        .send({ username: "auth-spec-4", password: "tomatoes", role: "admin" })
        .expect(501);
      await request(server)
        .patch(`/api/v2/users/${userId}`)
        .send({ password: "potatoes" })
        .expect(501);
      await request(server).delete(`/api/v2/users/${userId}`).expect(501);
      const users = await knex("users").whereIn("username", ["auth-spec", "auth-spec-4"]);
      assert.deepEqual(
        users.map(({ id }) => id),
        [userId],
      );
    });

    it("rejects changes from other websites and lets none read responses", async () => {
      const rename = () =>
        request(server)
          .patch(`${ZONES}/1`)
          .set("Origin", "http://other.example")
          .send({ name: "Zone 1" });
      validateMiddlewareValues(await rename().expect(403));
      await rename().set("X-Sproot-Request", "1").expect(200);

      const preflight = await request(server)
        .options(`${ZONES}/1`)
        .set("Origin", "http://other.example")
        .set("Access-Control-Request-Method", "PATCH")
        .set("Access-Control-Request-Headers", "x-sproot-request");
      const read = await request(server).get(ZONES).set("Origin", "http://other.example");
      for (const { headers } of [preflight, read]) {
        assert.notProperty(headers, "access-control-allow-origin");
        assert.notProperty(headers, "access-control-allow-headers");
      }
    });

    it("serves the API without a session and refuses logins", async () => {
      await request(server).get(ZONES).expect(200);
      const login = await request(server)
        .post("/api/v2/authenticate/login")
        .send(CREDENTIALS)
        .expect(501);
      validateMiddlewareValues(login);
      const session = await request(server).get("/api/v2/authenticate/session").expect(200);
      validateMiddlewareValues(session);
      assert.deepEqual(session.body.content.data, {
        authenticationEnabled: false,
        user: null,
        passwordOnly: false,
        timeZone: getServerTimeZone(),
      });
    });
  });

  describe("while it is on", () => {
    it("keeps ping and the session open and everything else closed", async () => {
      await request(authenticatedApp).get("/api/v2/ping").expect(200);
      const session = await request(authenticatedApp)
        .get("/api/v2/authenticate/session")
        .expect(200);
      assert.deepInclude(session.body.content.data, {
        authenticationEnabled: true,
        user: null,
        timeZone: null,
      });
      const response = await request(authenticatedApp).get(ZONES).expect(401);
      validateMiddlewareValues(response);
    });

    it("logs a browser in, lets it make changes, and locks it out after logout", async () => {
      const agent = request.agent(authenticatedApp);
      const login = await agent.post("/api/v2/authenticate/login").send(CREDENTIALS).expect(200);
      validateMiddlewareValues(login);
      const user = { id: userId, username: "auth-spec", email: null, role: "admin" };
      assert.deepEqual(login.body.content.data, { user });

      const session = await agent.get("/api/v2/authenticate/session").expect(200);
      assert.deepEqual(session.body.content.data, {
        authenticationEnabled: true,
        user,
        passwordOnly: false,
        timeZone: getServerTimeZone(),
      });
      await agent.get(ZONES).expect(200);

      const rename = () => agent.patch(`${ZONES}/1`).send({ name: "Zone 1" });
      await rename().expect(403);
      await rename().set("X-Sproot-Request", "1").expect(200);

      const cookie = login.headers["set-cookie"]![0]!.split(";")[0]!;
      await agent.post("/api/v2/authenticate/logout").expect(200);
      await request(authenticatedApp).get(ZONES).set("Cookie", cookie).expect(401);
    });

    it("asks only for a password while there is a single user", async () => {
      const others = await knex("users").whereNot("id", userId);
      await knex("users").whereNot("id", userId).delete();
      const { password } = CREDENTIALS;
      const isPasswordOnly = async () =>
        (await request(authenticatedApp).get("/api/v2/authenticate/session").expect(200)).body
          .content.data.passwordOnly;
      const login = (body: object) =>
        request(authenticatedApp).post("/api/v2/authenticate/login").send(body);
      try {
        assert.isTrue(await isPasswordOnly());
        await login({ password }).expect(200);
        await login({ password: "potato" }).expect(401);

        await knex("users").insert({ username: "auth-spec-3", hash: "hash", role: "viewer" });
        assert.isFalse(await isPasswordOnly());
        await login({ password }).expect(400);
      } finally {
        await knex("users").where("username", "auth-spec-3").delete();
        if (others.length > 0) {
          await knex("users").insert(others);
        }
      }
    });

    it("gives a script a bearer token that logout revokes", async () => {
      const response = await request(authenticatedApp)
        .post("/api/v2/authenticate/token")
        .send({ ...CREDENTIALS, username: "AUTH-SPEC" })
        .expect(200);
      const authorization = `Bearer ${response.body.content.data.token}`;

      const get = () => request(authenticatedApp).get(ZONES).set("Authorization", authorization);
      await get().expect(200);
      await request(authenticatedApp)
        .post("/api/v2/authenticate/logout")
        .set("Authorization", authorization)
        .expect(200);
      await get().expect(401);
    });

    it("rejects an expired session", async () => {
      const response = await request(authenticatedApp)
        .post("/api/v2/authenticate/token")
        .send(CREDENTIALS)
        .expect(200);
      await knex("user_sessions")
        .where("user_id", userId)
        .update({ expires_at: new Date(0) });
      await request(authenticatedApp)
        .get(ZONES)
        .set("Authorization", `Bearer ${response.body.content.data.token}`)
        .expect(401);
    });

    it("limits each role, and applies a role change to an open session", async () => {
      const admin = await loginAsync(CREDENTIALS);
      const added = await admin
        .post("/api/v2/users")
        .set("X-Sproot-Request", "1")
        .send({ username: "auth-spec-2", password: "tomatoes", role: "viewer" })
        .expect(201);
      await admin
        .post("/api/v2/users")
        .set("X-Sproot-Request", "1")
        .send({ username: "AUTH-spec-2", password: "tomatoes", role: "viewer" })
        .expect(409);
      const url = `/api/v2/users/${added.body.content.data.id}`;
      const other = await loginAsync({ username: "auth-spec-2", password: "tomatoes" });
      const press = () =>
        other
          .put("/api/v2/outputs/999999/control-mode")
          .set("X-Sproot-Request", "1")
          .send({ controlMode: "automatic" });

      await other.get(ZONES).expect(200);
      await press().expect(403);
      await admin.patch(url).set("X-Sproot-Request", "1").send({ role: "operator" }).expect(200);
      await press().expect(404);
      await other.get("/api/v2/users").expect(403);

      await admin.delete(url).set("X-Sproot-Request", "1").expect(200);
      await other.get(ZONES).expect(401);
    });

    it("keeps only the current session when users change their password", async () => {
      const current = await loginAsync(CREDENTIALS);
      const other = await loginAsync(CREDENTIALS);
      const change = (currentPassword: string, newPassword: string) =>
        current
          .put("/api/v2/users/me/password")
          .set("X-Sproot-Request", "1")
          .send({ currentPassword, newPassword });

      await change("wrong", "potatoes").expect(400);
      await change(CREDENTIALS.password, "potatoes").expect(200);
      await current.get(ZONES).expect(200);
      await other.get(ZONES).expect(401);
      await loginAsync({ ...CREDENTIALS, password: "potatoes" });
      await change("potatoes", CREDENTIALS.password).expect(200);
    });

    it("refuses malformed logins without counting them as attempts", async () => {
      for (const path of ["authenticate/login", "authenticate/token", "Authenticate/LOGIN/"]) {
        for (const body of [
          {},
          { username: "auth-spec" },
          { username: {}, password: "tomatoes" },
          { username: "auth-spec", password: ["tomatoes"] },
          { username: "auth-spec", password: "" },
        ]) {
          const response = await request(authenticatedApp)
            .post(`/api/v2/${path}`)
            .send(body)
            .expect(400);
          validateMiddlewareValues(response);
          assert.notProperty(response.headers, "set-cookie");
        }
      }
      await loginAsync(CREDENTIALS);
    });

    it("refuses invalid users and never stores a hash or id from a request", async () => {
      const admin = await loginAsync(CREDENTIALS);
      const patch = (id: string, body: object) =>
        admin.patch(`/api/v2/users/${id}`).set("X-Sproot-Request", "1").send(body);
      const before = await knex("users").where("id", userId).first();

      await patch(`${userId}`, { password: "short" }).expect(400);
      await patch(`${userId}`, { role: "root" }).expect(400);
      await patch(`${userId}`, { username: " " }).expect(400);
      await patch(`${userId}e6`, { username: "x" }).expect(404);
      await patch(`${userId}`, { id: 999999, hash: "x", email: null }).expect(200);

      assert.deepEqual(await knex("users").where("id", userId).first(), before);
    });

    it("rejects wrong credentials, then limits further attempts", async () => {
      const login = () =>
        request(authenticatedApp)
          .post("/api/v2/authenticate/login")
          .send({ ...CREDENTIALS, password: "potato" });
      const response = await login().expect(401);
      validateMiddlewareValues(response);
      await login().expect(401);
      await login().expect(401);
      await login().expect(429);
    });

    it("keeps counting wrong passwords when the same address logs in as someone else", async () => {
      const guest = { username: "auth-spec-5", password: "potatoes" };
      const db = app.get(DI_KEYS.SprootDB) as ISprootDB;
      const guestId = await db.users.addAsync({
        username: guest.username,
        hash: await hashPasswordAsync(guest.password),
        email: null,
        role: "viewer",
      });
      const guess = () =>
        request(authenticatedApp)
          .post("/api/v2/authenticate/login")
          .send({ ...CREDENTIALS, password: "potato" });
      try {
        await guess().expect(401);
        await guess().expect(401);
        await loginAsync(guest);
        await guess().expect(401);
        await guess().expect(429);
      } finally {
        await knex("users").where("id", guestId).delete();
      }
    });
  });
});
