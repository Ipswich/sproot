import { assert } from "chai";
import { Knex } from "knex";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { ISprootDB } from "../database/ISprootDB";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";

const KEY = "ab".repeat(32);
const NEW_KEY = "cd".repeat(32);

describe("Subcontroller keys", function () {
  this.timeout(10000);

  let knex: Knex;
  let sprootDB: ISprootDB;
  const created: number[] = [];

  before(() => {
    knex = app.get(DI_KEYS.KnexConnection);
    sprootDB = app.get(DI_KEYS.SprootDB);
  });

  afterEach(async () => {
    await knex("subcontrollers").whereIn("id", created.splice(0)).delete();
  });

  async function addAsync(overrides: Partial<SDBSubcontroller>): Promise<number> {
    const id = await sprootDB.subcontrollers.addAsync({
      name: "Keys Test",
      type: "ESP32",
      hostName: `keys-test-${created.length}`,
      deviceKey: null,
      pendingDeviceKey: null,
      hotspotPassword: null,
      pendingHotspotPassword: null,
      ...overrides,
    } as SDBSubcontroller);
    created.push(id);
    return id;
  }

  async function rowAsync(id: number): Promise<SDBSubcontroller> {
    return (await sprootDB.subcontrollers.getAllAsync()).find((device) => device.id === id)!;
  }

  it("stores keys and the hotspot password encrypted and reads them back decrypted", async function () {
    const id = await addAsync({
      deviceKey: KEY,
      pendingDeviceKey: NEW_KEY,
      hotspotPassword: "hotspot-pass",
      pendingHotspotPassword: "pending-pass",
    });

    const [stored] = await knex("subcontrollers").where("id", id);
    assert.notInclude(JSON.stringify(stored), KEY);
    assert.notInclude(JSON.stringify(stored), NEW_KEY);
    assert.notInclude(JSON.stringify(stored), "hotspot-pass");
    assert.notInclude(JSON.stringify(stored), "pending-pass");
    assert.deepInclude(await rowAsync(id), {
      deviceKey: KEY,
      pendingDeviceKey: NEW_KEY,
      hotspotPassword: "hotspot-pass",
      pendingHotspotPassword: "pending-pass",
    });
  });

  it("keeps the keys when the subcontroller is renamed", async function () {
    const id = await addAsync({ deviceKey: KEY, hotspotPassword: "hotspot-pass" });

    await sprootDB.subcontrollers.updateAsync({
      ...(await rowAsync(id)),
      name: "Renamed",
      deviceKey: null,
      hotspotPassword: null,
    });

    assert.deepInclude(await rowAsync(id), {
      name: "Renamed",
      deviceKey: KEY,
      hotspotPassword: "hotspot-pass",
    });
  });

  it("sets a pending key and hotspot password without touching the current ones", async function () {
    const id = await addAsync({ deviceKey: KEY, hotspotPassword: "old-pass" });

    assert.equal(
      await sprootDB.subcontrollers.setPendingDeviceKeyAsync(id, NEW_KEY, "new-pass"),
      1,
    );

    assert.deepInclude(await rowAsync(id), {
      deviceKey: KEY,
      pendingDeviceKey: NEW_KEY,
      hotspotPassword: "old-pass",
      pendingHotspotPassword: "new-pass",
    });
  });

  it("promotes the pending key and hotspot password together", async function () {
    const id = await addAsync({
      deviceKey: KEY,
      pendingDeviceKey: NEW_KEY,
      hotspotPassword: "old-pass",
      pendingHotspotPassword: "new-pass",
    });

    assert.equal(await sprootDB.subcontrollers.promotePendingDeviceKeyAsync(id, NEW_KEY), 1);

    assert.deepInclude(await rowAsync(id), {
      deviceKey: NEW_KEY,
      pendingDeviceKey: null,
      hotspotPassword: "new-pass",
      pendingHotspotPassword: null,
    });
  });

  it("keeps a confirmed hotspot password when promoting a key with none pending", async function () {
    const id = await addAsync({
      deviceKey: KEY,
      pendingDeviceKey: NEW_KEY,
      hotspotPassword: "confirmed-pass",
    });

    assert.equal(await sprootDB.subcontrollers.promotePendingDeviceKeyAsync(id, NEW_KEY), 1);

    assert.deepInclude(await rowAsync(id), {
      deviceKey: NEW_KEY,
      hotspotPassword: "confirmed-pass",
      pendingHotspotPassword: null,
    });
  });

  it("confirms the pending hotspot password without touching the keys", async function () {
    const id = await addAsync({
      deviceKey: KEY,
      pendingDeviceKey: NEW_KEY,
      hotspotPassword: "old-pass",
      pendingHotspotPassword: "new-pass",
    });

    assert.equal(
      await sprootDB.subcontrollers.confirmPendingHotspotPasswordAsync(id, "new-pass"),
      1,
    );

    assert.deepInclude(await rowAsync(id), {
      deviceKey: KEY,
      pendingDeviceKey: NEW_KEY,
      hotspotPassword: "new-pass",
      pendingHotspotPassword: null,
    });
  });

  it("does not confirm a hotspot password that is not the pending one", async function () {
    const id = await addAsync({ hotspotPassword: "old-pass", pendingHotspotPassword: "new-pass" });

    assert.equal(
      await sprootDB.subcontrollers.confirmPendingHotspotPasswordAsync(id, "other-pass"),
      0,
    );
    assert.deepInclude(await rowAsync(id), {
      hotspotPassword: "old-pass",
      pendingHotspotPassword: "new-pass",
    });

    await sprootDB.subcontrollers.confirmPendingHotspotPasswordAsync(id, "new-pass");
    assert.equal(
      await sprootDB.subcontrollers.confirmPendingHotspotPasswordAsync(id, "new-pass"),
      0,
    );
    assert.equal(
      await sprootDB.subcontrollers.confirmPendingHotspotPasswordAsync(999999, "new-pass"),
      0,
    );
  });

  it("does not promote a key that is no longer the pending key", async function () {
    const id = await addAsync({ deviceKey: KEY, pendingDeviceKey: NEW_KEY });

    assert.equal(await sprootDB.subcontrollers.promotePendingDeviceKeyAsync(id, KEY), 0);
    assert.deepInclude(await rowAsync(id), { deviceKey: KEY, pendingDeviceKey: NEW_KEY });

    await sprootDB.subcontrollers.promotePendingDeviceKeyAsync(id, NEW_KEY);
    assert.equal(await sprootDB.subcontrollers.promotePendingDeviceKeyAsync(id, NEW_KEY), 0);
  });

  it("does not promote a key for a subcontroller that does not exist", async function () {
    assert.equal(await sprootDB.subcontrollers.promotePendingDeviceKeyAsync(999999, NEW_KEY), 0);
  });
});
