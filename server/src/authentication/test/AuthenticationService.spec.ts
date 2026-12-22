import { createHash } from "node:crypto";
import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { SDBUser } from "@sproot/common/database/SDBUser";
import type { IUserSessionsRepository } from "../../database/repositories/sessions/IUserSessionsRepository";
import type { IUsersRepository } from "../../database/repositories/users/IUsersRepository";
import type { DeepStubbed } from "../../test/stubs";
import { AuthenticationService } from "../AuthenticationService";
import { hashPasswordAsync, verifyPasswordAsync } from "../Passwords";

const DURATION_MS = 60_000;
const NOW = new Date("2026-01-01T00:00:00Z");
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

describe("AuthenticationService", function () {
  this.timeout(10_000);
  let users: DeepStubbed<IUsersRepository>;
  let sessions: DeepStubbed<IUserSessionsRepository>;
  let logger: { info: sinon.SinonStub; warn: sinon.SinonStub };
  let service: AuthenticationService;
  let user: SDBUser;

  before(async () => {
    user = {
      id: 7,
      username: "Ada",
      hash: await hashPasswordAsync("tomato"),
      email: null,
      role: "operator",
    };
  });

  beforeEach(() => {
    sinon.useFakeTimers({ now: NOW, toFake: ["Date"] });
    users = {
      getAllAsync: sinon.stub(),
      getByIdAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
      lockAdminIdsAsync: sinon.stub(),
      getByUsernameAsync: sinon.stub(),
      countAsync: sinon.stub(),
      addAsync: sinon.stub(),
    };
    sessions = {
      addAsync: sinon.stub(),
      getActiveAsync: sinon.stub(),
      extendAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
      deleteForUserAsync: sinon.stub(),
      deleteExpiredAsync: sinon.stub(),
    };
    logger = { info: sinon.stub(), warn: sinon.stub() };
    service = new AuthenticationService(
      users,
      sessions,
      { enabled: true, sessionDurationMs: DURATION_MS },
      logger as unknown as winston.Logger,
    );
  });

  afterEach(() => sinon.restore());

  it("starts a session and stores only the token's hash", async () => {
    users.getByUsernameAsync.resolves(user);

    const session = await service.loginAsync("ada", "tomato");

    const expiresAt = new Date(NOW.getTime() + DURATION_MS);
    assert.deepEqual(session!.user, { id: 7, username: "Ada", email: null, role: "operator" });
    assert.deepEqual(session!.expiresAt, expiresAt);
    assert.deepEqual(sessions.addAsync.firstCall.args[0], {
      tokenHash: sha256(session!.token),
      userId: 7,
      expiresAt,
    });
    assert.isTrue(sessions.deleteExpiredAsync.calledOnce);
  });

  it("starts no session for a wrong password or an unknown user", async () => {
    users.getByUsernameAsync.resolves(user);
    assert.isNull(await service.loginAsync("ada", "potato"));
    users.getByUsernameAsync.resolves(null);
    assert.isNull(await service.loginAsync("bob", "tomato"));

    assert.isTrue(sessions.addAsync.notCalled);
  });

  it("names the only user, and nobody when there are none or several", async () => {
    const { hash: _hash, ...listed } = user;
    users.getAllAsync.resolves([listed]);
    assert.equal(await service.getOnlyUsernameAsync(), "Ada");
    users.getAllAsync.resolves([listed, { ...listed, id: 8, username: "Bob" }]);
    assert.isNull(await service.getOnlyUsernameAsync());
    users.getAllAsync.resolves([]);
    assert.isNull(await service.getOnlyUsernameAsync());
  });

  it("looks sessions up and ends them by the token's hash", async () => {
    sessions.getActiveAsync.resolves(null);

    assert.isNull(await service.getSessionAsync("token"));
    await service.logoutAsync("token");

    assert.deepEqual(sessions.getActiveAsync.firstCall.args, [sha256("token"), NOW]);
    assert.isTrue(sessions.deleteAsync.calledOnceWith(sha256("token")));
  });

  it("extends a session only once half its duration has passed", async () => {
    const fresh = new Date(NOW.getTime() + DURATION_MS / 2 + 1);
    assert.isNull(await service.extendIfDueAsync("token", fresh));
    assert.isTrue(sessions.extendAsync.notCalled);

    const due = new Date(NOW.getTime() + DURATION_MS / 2);
    const extended = await service.extendIfDueAsync("token", due);
    assert.deepEqual(extended, new Date(NOW.getTime() + DURATION_MS));
    assert.isTrue(sessions.extendAsync.calledOnceWith(sha256("token"), extended!));
  });

  describe("createDefaultUserAsync", () => {
    const defaults = { username: "admin", password: "tomato", email: "" };

    it("creates an admin when there are no users", async () => {
      users.countAsync.resolves(0);

      await service.createDefaultUserAsync(defaults);

      const { hash, ...added } = users.addAsync.firstCall.args[0];
      assert.deepEqual(added, { username: "admin", email: null, role: "admin" });
      assert.isTrue(await verifyPasswordAsync("tomato", hash));
    });

    it("does nothing while authentication is off", async () => {
      users.countAsync.resolves(0);
      const disabled = new AuthenticationService(
        users,
        sessions,
        { enabled: false, sessionDurationMs: DURATION_MS },
        logger as unknown as winston.Logger,
      );
      await disabled.createDefaultUserAsync(defaults);
      assert.isTrue(users.addAsync.notCalled);
      assert.isTrue(logger.warn.notCalled);
    });

    it("does nothing once a user exists", async () => {
      users.countAsync.resolves(1);
      await service.createDefaultUserAsync(defaults);
      assert.isTrue(users.addAsync.notCalled);
    });

    it("warns instead of failing when the defaults are missing", async () => {
      users.countAsync.resolves(0);
      await service.createDefaultUserAsync({ ...defaults, password: undefined });
      assert.isTrue(users.addAsync.notCalled);
      assert.isTrue(logger.warn.calledOnce);
    });
  });
});
