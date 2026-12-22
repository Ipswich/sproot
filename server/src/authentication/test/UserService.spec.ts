import { assert } from "chai";
import * as sinon from "sinon";
import { SDBUser } from "@sproot/common/database/SDBUser";
import type { ISprootDB, ISprootTransaction } from "../../database/ISprootDB";
import { hashPasswordAsync, verifyPasswordAsync } from "../Passwords";
import { LastAdminError, UserService } from "../UserService";

describe("UserService", function () {
  this.timeout(10_000);
  let user: SDBUser;
  let users: Record<string, sinon.SinonStub>;
  let deleteForUserAsync: sinon.SinonStub;
  let service: UserService;

  before(async () => {
    user = {
      id: 1,
      username: "ada",
      hash: await hashPasswordAsync("tomatoes"),
      email: null,
      role: "admin",
    };
  });

  beforeEach(() => {
    users = {
      getAllAsync: sinon.stub(),
      getByIdAsync: sinon.stub().resolves(user),
      getByUsernameAsync: sinon.stub().resolves(null),
      addAsync: sinon.stub().resolves(5),
      updateAsync: sinon.stub().resolves(),
      deleteAsync: sinon.stub().resolves(),
      lockAdminIdsAsync: sinon.stub().resolves([1, 2]),
    };
    deleteForUserAsync = sinon.stub().resolves();
    const transaction = {
      users,
      userSessions: { deleteForUserAsync },
    } as unknown as ISprootTransaction;
    service = new UserService({
      users,
      runInTransactionAsync: (work: (transaction: ISprootTransaction) => Promise<unknown>) =>
        work(transaction),
    } as unknown as ISprootDB);
  });

  async function rejectionAsync(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
      () => undefined,
      (err: unknown) => err,
    );
  }

  it("adds a user with a hashed password and returns it without the hash", async () => {
    const added = await service.addAsync({
      username: "bob",
      password: "potatoes",
      email: null,
      role: "viewer",
    });

    assert.deepEqual(added, { id: 5, username: "bob", email: null, role: "viewer" });
    assert.isTrue(await verifyPasswordAsync("potatoes", users["addAsync"]!.firstCall.args[0].hash));
  });

  it("returns a user without the hash", async () => {
    assert.deepEqual(await service.getByIdAsync(1), {
      id: 1,
      username: "ada",
      email: null,
      role: "admin",
    });
    users["getByIdAsync"]!.resolves(null);
    assert.isNull(await service.getByIdAsync(1));
  });

  it("updates fields without ending sessions or checking for admins", async () => {
    const updated = await service.updateAsync(1, { email: "ada@example.com" });

    assert.equal(updated!.email, "ada@example.com");
    assert.isTrue(users["updateAsync"]!.calledOnceWith(1, { email: "ada@example.com" }));
    assert.isTrue(deleteForUserAsync.notCalled);
    assert.isTrue(users["lockAdminIdsAsync"]!.notCalled);
  });

  it("ends the user's other sessions when it sets a password", async () => {
    await service.updateAsync(1, { password: "potatoes" }, "current");

    const changes = users["updateAsync"]!.firstCall.args[1];
    assert.deepEqual(Object.keys(changes), ["hash"]);
    assert.isTrue(await verifyPasswordAsync("potatoes", changes.hash));
    assert.isTrue(deleteForUserAsync.calledOnceWith(1, "current"));
  });

  it("returns null when there is no user to update", async () => {
    users["getByIdAsync"]!.resolves(null);
    assert.isNull(await service.updateAsync(1, { password: "potatoes" }));
    assert.isTrue(users["updateAsync"]!.notCalled);
    assert.isTrue(deleteForUserAsync.notCalled);
  });

  it("keeps the last admin", async () => {
    users["lockAdminIdsAsync"]!.resolves([1]);

    assert.instanceOf(
      await rejectionAsync(service.updateAsync(1, { role: "viewer" })),
      LastAdminError,
    );
    assert.instanceOf(await rejectionAsync(service.deleteAsync(1)), LastAdminError);
    assert.isTrue(users["updateAsync"]!.notCalled);
    assert.isTrue(users["deleteAsync"]!.notCalled);

    await service.updateAsync(1, { role: "admin" });
    await service.updateAsync(2, { role: "viewer" });
  });

  it("deletes a user, and reports when there is none", async () => {
    assert.isTrue(await service.deleteAsync(1));
    assert.isTrue(users["deleteAsync"]!.calledOnceWith(1));
    users["getByIdAsync"]!.resolves(null);
    assert.isFalse(await service.deleteAsync(9));
  });

  it("resets an existing user to an admin, or adds a missing one", async () => {
    assert.equal(await service.resetAdminAsync("bob", "potatoes"), "created");
    assert.deepInclude(users["addAsync"]!.firstCall.args[0], { username: "bob", role: "admin" });

    users["getByUsernameAsync"]!.resolves({ ...user, role: "viewer" });
    assert.equal(await service.resetAdminAsync("ada", "potatoes"), "reset");
    const [id, changes] = users["updateAsync"]!.firstCall.args;
    assert.equal(id, 1);
    assert.equal(changes.role, "admin");
    assert.isTrue(await verifyPasswordAsync("potatoes", changes.hash));
    assert.isTrue(deleteForUserAsync.calledOnceWith(1, undefined));
    assert.isTrue(users["addAsync"]!.calledOnce);
  });

  it("changes a user's own password only with the current one", async () => {
    assert.isFalse(await service.changeOwnPasswordAsync(1, "wrong", "potatoes", "current"));
    assert.isTrue(users["updateAsync"]!.notCalled);

    assert.isTrue(await service.changeOwnPasswordAsync(1, "tomatoes", "potatoes", "current"));
    assert.isTrue(deleteForUserAsync.calledOnceWith(1, "current"));
  });
});
