import { assert } from "chai";
import express from "express";
import * as sinon from "sinon";
import request from "supertest";
import { LoginRateLimiter } from "../../../../authentication/LoginRateLimiter";
import { LastAdminError } from "../../../../authentication/UserService";
import { UsernameTakenError } from "../../../../database/repositories/users/IUsersRepository";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import usersRouter from "../UsersRouter";

const USERS = "/api/v2/users";
const USER = { id: 3, username: "ada", email: null, role: "viewer" };
const NEW_USER = { username: "ada", password: "tomatoes", role: "viewer" };
const PASSWORDS = { currentPassword: "tomatoes", newPassword: "potatoes" };

describe("UsersRouter", () => {
  let service: Record<string, sinon.SinonStub>;
  let authentication: { enabled: boolean };
  let role: string;
  let logger: { info: sinon.SinonStub; warn: sinon.SinonStub };
  let app: express.Express;

  beforeEach(() => {
    service = {
      getAllAsync: sinon.stub().resolves([USER]),
      getByIdAsync: sinon.stub().resolves(USER),
      addAsync: sinon.stub().resolves(USER),
      updateAsync: sinon.stub().resolves(USER),
      deleteAsync: sinon.stub().resolves(true),
      changeOwnPasswordAsync: sinon.stub().resolves(true),
    };
    authentication = { enabled: true };
    role = "admin";
    app = express();
    app.set(DI_KEYS.AuthenticationService, authentication);
    app.set(DI_KEYS.UserService, service);
    logger = { info: sinon.stub(), warn: sinon.stub() };
    app.set(DI_KEYS.Logger, logger);
    app.set(DI_KEYS.LoginRateLimiter, new LoginRateLimiter(2, 60_000));
    app.use(express.json());
    app.use((_req: express.Request, res: express.Response, next: express.NextFunction) => {
      res.locals["user"] = { ...USER, role };
      res.locals["sessionTokenHash"] = "current";
      next();
    });
    app.use(USERS, usersRouter);
  });

  it("returns users", async () => {
    assert.deepEqual((await request(app).get(USERS).expect(200)).body.content.data, [USER]);
    assert.deepEqual((await request(app).get(`${USERS}/3`).expect(200)).body.content.data, USER);
    assert.isTrue(service["getByIdAsync"]!.calledOnceWith(3));
  });

  it("adds, updates and deletes a user", async () => {
    await request(app).post(USERS).send(NEW_USER).expect(201);
    assert.isTrue(service["addAsync"]!.calledOnceWith({ ...NEW_USER, email: null }));
    await request(app).patch(`${USERS}/3`).send({ role: "admin" }).expect(200);
    assert.isTrue(service["updateAsync"]!.calledOnceWith(3, { role: "admin" }, "current"));
    await request(app).delete(`${USERS}/3`).expect(200);
    assert.isTrue(service["deleteAsync"]!.calledOnceWith(3));
  });

  it("logs who changed which user, without passwords or email addresses", async () => {
    await request(app)
      .post(USERS)
      .send({ ...NEW_USER, email: "ada@example.com" })
      .expect(201);
    await request(app)
      .patch(`${USERS}/3`)
      .send({ password: "potatoes", role: "viewer" })
      .expect(200);
    await request(app).delete(`${USERS}/3`).expect(200);
    await request(app).put(`${USERS}/me/password`).send(PASSWORDS).expect(200);
    service["changeOwnPasswordAsync"]!.resolves(false);
    await request(app).put(`${USERS}/me/password`).send(PASSWORDS).expect(400);

    assert.deepEqual(
      logger.info.args.map(([message, attributes]) => [
        attributes["sproot.account.action"],
        message,
      ]),
      [
        ["add_user", "ada added the user ada (viewer)"],
        ["update_user", "ada updated the user ada (viewer), setting password, role"],
        ["delete_user", "ada deleted the user with Id 3"],
        ["change_password", "ada changed their own password"],
      ],
    );
    assert.equal(logger.warn.firstCall.args[1]["sproot.account.action"], "change_password_failed");
    const logged = JSON.stringify([...logger.info.args, ...logger.warn.args]);
    assert.notMatch(logged, /tomatoes|potatoes|example\.com/);
  });

  it("logs nothing for a change that was refused", async () => {
    service["addAsync"]!.rejects(new UsernameTakenError("ada"));
    service["updateAsync"]!.resolves(null);
    service["deleteAsync"]!.rejects(new LastAdminError());
    await request(app).post(USERS).send(NEW_USER).expect(409);
    await request(app).patch(`${USERS}/3`).send({ role: "viewer" }).expect(404);
    await request(app).delete(`${USERS}/3`).expect(409);
    sinon.assert.notCalled(logger.info);
  });

  it("returns 400 for fields that only the handlers check", async () => {
    await request(app)
      .post(USERS)
      .send({ ...NEW_USER, username: " " })
      .expect(400);
    await request(app).patch(`${USERS}/3`).send({ email: "ada" }).expect(400);
    sinon.assert.notCalled(service["addAsync"]!);
    sinon.assert.notCalled(service["updateAsync"]!);
  });

  it("returns 404 for a user that does not exist", async () => {
    service["getByIdAsync"]!.resolves(null);
    service["updateAsync"]!.resolves(null);
    service["deleteAsync"]!.resolves(false);
    await request(app).get(`${USERS}/3`).expect(404);
    await request(app).patch(`${USERS}/3`).send({}).expect(404);
    await request(app).delete(`${USERS}/3`).expect(404);
  });

  it("returns 409 for a username in use and for the last admin", async () => {
    service["addAsync"]!.rejects(new UsernameTakenError("ada"));
    service["updateAsync"]!.rejects(new LastAdminError());
    service["deleteAsync"]!.rejects(new LastAdminError());
    const response = await request(app).post(USERS).send(NEW_USER).expect(409);
    assert.deepEqual(response.body.error.details, ["The username ada is already in use."]);
    await request(app).patch(`${USERS}/3`).send({ role: "viewer" }).expect(409);
    await request(app).delete(`${USERS}/3`).expect(409);
  });

  it("returns 503 when the database fails", async () => {
    for (const stub of Object.values(service)) {
      stub.rejects(new Error("boom"));
    }
    await request(app).get(USERS).expect(503);
    await request(app).get(`${USERS}/3`).expect(503);
    await request(app).post(USERS).send(NEW_USER).expect(503);
    await request(app).patch(`${USERS}/3`).send({}).expect(503);
    await request(app).delete(`${USERS}/3`).expect(503);
    await request(app).put(`${USERS}/me/password`).send(PASSWORDS).expect(503);
  });

  describe("PUT /me/password", () => {
    it("changes the password of any role's own account, and nothing else for non-admins", async () => {
      role = "viewer";
      await request(app).put(`${USERS}/me/password`).send(PASSWORDS).expect(200);
      assert.isTrue(
        service["changeOwnPasswordAsync"]!.calledOnceWith(3, "tomatoes", "potatoes", "current"),
      );
      await request(app).get(`${USERS}/3`).expect(403);
      await request(app).patch(`${USERS}/3`).send({ role: "admin" }).expect(403);
    });

    it("returns 400 for a new password of too many bytes", async () => {
      const response = await request(app)
        .put(`${USERS}/me/password`)
        .send({ ...PASSWORDS, newPassword: "é".repeat(37) })
        .expect(400);
      assert.deepEqual(response.body.error.details, [
        "newPassword must be at least 8 characters and at most 72 bytes",
      ]);
      sinon.assert.notCalled(service["changeOwnPasswordAsync"]!);
    });

    it("limits wrong current passwords", async () => {
      service["changeOwnPasswordAsync"]!.resolves(false);
      const put = () => request(app).put(`${USERS}/me/password`).send(PASSWORDS);
      const response = await put().expect(400);
      assert.deepEqual(response.body.error.details, ["The current password is wrong."]);
      await put().expect(400);
      const limited = await put().expect(429);
      assert.equal(limited.headers["retry-after"], "60");
      assert.deepEqual(limited.body.error.details, ["Too many attempts. Try again in 1 minute."]);
    });
  });

  it("returns 501 for everything while authentication is off", async () => {
    authentication.enabled = false;
    await request(app).get(USERS).expect(501);
    await request(app).get(`${USERS}/3`).expect(501);
    await request(app).post(USERS).send(NEW_USER).expect(501);
    await request(app).patch(`${USERS}/3`).send({ role: "admin" }).expect(501);
    await request(app).delete(`${USERS}/3`).expect(501);
    await request(app).put(`${USERS}/me/password`).send(PASSWORDS).expect(501);
    for (const method of Object.values(service)) {
      assert.isTrue(method.notCalled);
    }
  });
});
