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

const CREDENTIALS = { username: "auth-spec", password: "tomato" };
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

  describe("while it is off", () => {
    it("serves the API without a session and refuses logins", async () => {
      await request(server).get(ZONES).expect(200);
      const login = await request(server)
        .post("/api/v2/authenticate/login")
        .send(CREDENTIALS)
        .expect(501);
      validateMiddlewareValues(login);
      const session = await request(server).get("/api/v2/authenticate/session").expect(200);
      validateMiddlewareValues(session);
      assert.deepEqual(session.body.content.data, { authenticationEnabled: false, user: null });
    });
  });

  describe("while it is on", () => {
    it("keeps ping and the session open and everything else closed", async () => {
      await request(authenticatedApp).get("/api/v2/ping").expect(200);
      const session = await request(authenticatedApp)
        .get("/api/v2/authenticate/session")
        .expect(200);
      assert.deepEqual(session.body.content.data, { authenticationEnabled: true, user: null });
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
      assert.deepEqual(session.body.content.data, { authenticationEnabled: true, user });
      await agent.get(ZONES).expect(200);

      const rename = () => agent.patch(`${ZONES}/1`).send({ name: "Zone 1" });
      await rename().expect(403);
      await rename().set("X-Sproot-Request", "1").expect(200);

      const cookie = login.headers["set-cookie"]![0]!.split(";")[0]!;
      await agent.post("/api/v2/authenticate/logout").expect(200);
      await request(authenticatedApp).get(ZONES).set("Cookie", cookie).expect(401);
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
        await request(authenticatedApp).post("/api/v2/authenticate/login").send(guest).expect(200);
        await guess().expect(401);
        await guess().expect(429);
      } finally {
        await knex("users").where("id", guestId).delete();
      }
    });
  });
});
