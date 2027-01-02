import { assert } from "chai";
import { Knex } from "knex";
import { LastAdminError, UserService } from "../authentication/UserService";
import { ISprootDB } from "../database/ISprootDB";
import { UsernameTakenError } from "../database/repositories/users/IUsersRepository";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { app } from "./setup";

const NOW = new Date("2026-01-01T00:00:00Z");
const LATER = new Date("2026-01-02T00:00:00Z");
const NEW_USER = { username: "Accounts-Spec", hash: "hash", email: null, role: "viewer" } as const;

describe("User accounts and sessions", () => {
  let db: ISprootDB;
  let knex: Knex;
  let userId: number;

  beforeEach(async () => {
    db = app.get(DI_KEYS.SprootDB) as ISprootDB;
    knex = app.get(DI_KEYS.KnexConnection) as Knex;
    userId = await db.users.addAsync(NEW_USER);
  });

  afterEach(async () => {
    await knex("users").where("id", userId).delete();
  });

  async function rejectionAsync(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
      () => undefined,
      (err: unknown) => err,
    );
  }

  it("finds a user in any case, and refuses a username that differs only by case", async () => {
    assert.deepEqual(await db.users.getByUsernameAsync("accounts-SPEC"), {
      id: userId,
      ...NEW_USER,
    });
    assert.isNull(await db.users.getByUsernameAsync("accounts-%"));
    assert.instanceOf(
      await rejectionAsync(db.users.addAsync({ ...NEW_USER, username: "accounts-spec" })),
      UsernameTakenError,
    );
  });

  it("refuses to rename a user to a username in use", async () => {
    const otherId = await db.users.addAsync({ ...NEW_USER, username: "spec-rename" });
    try {
      assert.instanceOf(
        await rejectionAsync(db.users.updateAsync(otherId, { username: "accounts-spec" })),
        UsernameTakenError,
      );
      assert.equal((await db.users.getByIdAsync(otherId))!.username, "spec-rename");
    } finally {
      await db.users.deleteAsync(otherId);
    }
  });

  it("refuses an unknown role", async () => {
    const error = await rejectionAsync(
      knex("users").insert({ username: "other", hash: "hash", role: "root" }),
    );
    assert.equal((error as { code?: string }).code, "23514");
  });

  it("updates, lists and deletes users", async () => {
    await db.users.updateAsync(userId, { email: "spec@example.com", role: "operator" });
    const user = { id: userId, username: "Accounts-Spec", email: "spec@example.com" };
    assert.deepInclude(await db.users.getAllAsync(), { ...user, role: "operator" });

    await db.users.updateAsync(userId, {});
    assert.equal((await db.users.getByIdAsync(userId))!.hash, "hash");

    await db.users.deleteAsync(userId);
    assert.isNull(await db.users.getByIdAsync(userId));
  });

  it("never lets two requests at once remove the last two admins", async () => {
    const service = new UserService(db);
    await knex("users").where("id", userId).update({ role: "admin" });
    const otherId = await db.users.addAsync({ ...NEW_USER, username: "spec-2", role: "admin" });
    const others = (await db.users.getAllAsync()).filter(
      ({ id, role }) => role === "admin" && id !== userId && id !== otherId,
    );
    const otherIds = others.map(({ id }) => id);
    await knex("users").whereIn("id", otherIds).update({ role: "viewer" });

    try {
      const results = await Promise.allSettled([
        service.updateAsync(userId, { role: "viewer" }),
        service.deleteAsync(otherId),
      ]);
      const failures = results.filter((result) => result.status === "rejected");
      assert.equal(failures.length, 1);
      assert.instanceOf(failures[0]!.reason, LastAdminError);
    } finally {
      await knex("users").whereIn("id", otherIds).update({ role: "admin" });
      await knex("users").where("id", otherId).delete();
    }
  });

  it("restores a demoted user as an admin and ends their sessions", async () => {
    await db.userSessions.addAsync({ tokenHash: "spec-e", userId, expiresAt: LATER });

    assert.equal(await new UserService(db).resetAdminAsync("ACCOUNTS-spec", "tomatoes"), "reset");

    const user = await db.users.getByIdAsync(userId);
    assert.deepInclude(user, { username: "Accounts-Spec", role: "admin" });
    assert.notEqual(user!.hash, "hash");
    assert.isNull(await db.userSessions.getActiveAsync("spec-e", NOW));
  });

  it("ends a user's sessions, except the one to keep", async () => {
    await db.userSessions.addAsync({ tokenHash: "spec-c", userId, expiresAt: LATER });
    await db.userSessions.addAsync({ tokenHash: "spec-d", userId, expiresAt: LATER });

    await db.userSessions.deleteForUserAsync(userId, "spec-c");
    assert.isNotNull(await db.userSessions.getActiveAsync("spec-c", NOW));
    assert.isNull(await db.userSessions.getActiveAsync("spec-d", NOW));

    await db.userSessions.deleteForUserAsync(userId);
    assert.isNull(await db.userSessions.getActiveAsync("spec-c", NOW));
  });

  it("counts users", async () => {
    const [row] = await knex("users").count("* as count");
    assert.equal(await db.users.countAsync(), Number(row!["count"]));
  });

  it("returns, extends and deletes a session", async () => {
    await db.userSessions.addAsync({ tokenHash: "spec-a", userId, expiresAt: LATER });

    assert.deepEqual(await db.userSessions.getActiveAsync("spec-a", NOW), {
      user: { id: userId, username: "Accounts-Spec", email: null, role: "viewer" },
      expiresAt: LATER,
    });
    assert.isNull(await db.userSessions.getActiveAsync("spec-a", LATER));

    const extended = new Date("2026-01-03T00:00:00Z");
    await db.userSessions.extendAsync("spec-a", extended);
    assert.deepEqual((await db.userSessions.getActiveAsync("spec-a", LATER))?.expiresAt, extended);

    await db.userSessions.deleteAsync("spec-a");
    assert.isNull(await db.userSessions.getActiveAsync("spec-a", NOW));
  });

  it("deletes only expired sessions", async () => {
    await db.userSessions.addAsync({ tokenHash: "spec-old", userId, expiresAt: NOW });
    await db.userSessions.addAsync({ tokenHash: "spec-new", userId, expiresAt: LATER });

    await db.userSessions.deleteExpiredAsync(NOW);

    const rows = await knex("user_sessions").where("user_id", userId).select("token_hash");
    assert.deepEqual(rows, [{ token_hash: "spec-new" }]);
  });

  it("deletes a user's sessions with the user", async () => {
    await db.userSessions.addAsync({ tokenHash: "spec-b", userId, expiresAt: LATER });
    await knex("users").where("id", userId).delete();
    assert.isNull(await db.userSessions.getActiveAsync("spec-b", NOW));
  });
});
