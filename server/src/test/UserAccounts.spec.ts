import { assert } from "chai";
import { Knex } from "knex";
import { ISprootDB } from "../database/ISprootDB";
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

  async function rejectionCodeAsync(promise: Promise<unknown>): Promise<string | undefined> {
    return promise.then(
      () => undefined,
      (err: { code?: string }) => err.code,
    );
  }

  it("finds a user in any case, and refuses a username that differs only by case", async () => {
    assert.deepEqual(await db.users.getByUsernameAsync("accounts-SPEC"), {
      id: userId,
      ...NEW_USER,
    });
    assert.isNull(await db.users.getByUsernameAsync("accounts-%"));
    assert.equal(
      await rejectionCodeAsync(db.users.addAsync({ ...NEW_USER, username: "accounts-spec" })),
      "23505",
    );
  });

  it("refuses an unknown role", async () => {
    assert.equal(
      await rejectionCodeAsync(
        knex("users").insert({ username: "other", hash: "hash", role: "root" }),
      ),
      "23514",
    );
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
