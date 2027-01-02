import { assert } from "chai";
import sinon from "sinon";
import { Knex } from "knex";
import { encrypt } from "@sproot/common/utility/Crypto";
import { SubcontrollersRepository } from "../SubcontrollersRepository";

const SECRET = "current secret";
const KEY = "ab".repeat(32);

function createRepository(rows: unknown[]) {
  const builder = {
    select: sinon.stub().returnsThis(),
    where: sinon.stub().returnsThis(),
    orderBy: sinon.stub().returnsThis(),
    update: sinon.stub().resolves(1),
    then: (onfulfilled: (value: unknown) => unknown) => Promise.resolve(rows).then(onfulfilled),
  };
  const repository = new SubcontrollersRepository((() => builder) as unknown as Knex);
  return { repository, update: builder.update };
}

describe("SubcontrollersRepository.ts tests", () => {
  let savedSecret: string | undefined;

  before(() => {
    savedSecret = process.env["ENCRYPTION_KEY"];
    process.env["ENCRYPTION_KEY"] = SECRET;
  });

  after(() => {
    if (savedSecret === undefined) {
      delete process.env["ENCRYPTION_KEY"];
    } else {
      process.env["ENCRYPTION_KEY"] = savedSecret;
    }
  });

  describe("getAllAsync", () => {
    it("reads secrets it cannot decrypt as null and keeps the rest of the row", async () => {
      const { repository } = createRepository([
        {
          id: 1,
          name: "Shed",
          type: "esp32",
          hostName: "shed.local",
          deviceKey: encrypt(KEY, "another secret"),
          pendingDeviceKey: encrypt(KEY, "another secret"),
          hotspotPassword: encrypt("hotspot-pass", "another secret"),
          pendingHotspotPassword: "not encrypted",
        },
        {
          id: 2,
          name: "Greenhouse",
          type: "esp32",
          hostName: "greenhouse.local",
          deviceKey: encrypt(KEY, SECRET),
          pendingDeviceKey: null,
          hotspotPassword: encrypt("hotspot-pass", SECRET),
          pendingHotspotPassword: null,
        },
      ]);

      assert.deepEqual(await repository.getAllAsync(), [
        {
          id: 1,
          name: "Shed",
          type: "esp32",
          hostName: "shed.local",
          deviceKey: null,
          pendingDeviceKey: null,
          hotspotPassword: null,
          pendingHotspotPassword: null,
        },
        {
          id: 2,
          name: "Greenhouse",
          type: "esp32",
          hostName: "greenhouse.local",
          deviceKey: KEY,
          pendingDeviceKey: null,
          hotspotPassword: "hotspot-pass",
          pendingHotspotPassword: null,
        },
      ]);
    });
  });

  describe("promotePendingDeviceKeyAsync", () => {
    it("promotes nothing when the pending key cannot be decrypted", async () => {
      const { repository, update } = createRepository([
        { pendingDeviceKey: encrypt(KEY, "another secret"), pendingHotspotPassword: null },
      ]);

      assert.equal(await repository.promotePendingDeviceKeyAsync(1, KEY), 0);
      sinon.assert.notCalled(update);
    });
  });

  describe("confirmPendingHotspotPasswordAsync", () => {
    it("confirms nothing when the pending password cannot be decrypted", async () => {
      const { repository, update } = createRepository([
        { pendingHotspotPassword: encrypt("hotspot-pass", "another secret") },
      ]);

      assert.equal(await repository.confirmPendingHotspotPasswordAsync(1, "hotspot-pass"), 0);
      sinon.assert.notCalled(update);
    });
  });
});
