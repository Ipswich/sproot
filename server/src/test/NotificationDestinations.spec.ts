import { assert } from "chai";
import { Knex } from "knex";
import { encrypt } from "@sproot/common/utility/Crypto";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { ISprootDB } from "../database/ISprootDB";
import type { NewNotificationDestination } from "../database/repositories/notifications/INotificationDestinationsRepository";

const URL = "pover://user@secret-token";

describe("Notification destinations", function () {
  this.timeout(10000);

  let knex: Knex;
  let sprootDB: ISprootDB;
  const created: number[] = [];

  before(() => {
    knex = app.get(DI_KEYS.KnexConnection);
    sprootDB = app.get(DI_KEYS.SprootDB);
  });

  afterEach(async () => {
    await knex("notification_destinations").whereIn("id", created.splice(0)).delete();
  });

  async function addAsync(overrides: Partial<NewNotificationDestination> = {}): Promise<number> {
    const id = await sprootDB.notificationDestinations.addAsync({
      name: "Phone",
      appriseUrl: URL,
      scheme: "pover",
      minSeverity: "warning",
      maxPerHour: 10,
      maxBodyLength: 1024,
      enabled: true,
      ...overrides,
    });
    created.push(id);
    return id;
  }

  it("stores the Apprise URL encrypted and reads it back decrypted", async function () {
    const id = await addAsync();

    const [stored] = await knex("notification_destinations").where("id", id);
    assert.notInclude(JSON.stringify(stored), "secret-token");
    assert.deepEqual(await sprootDB.notificationDestinations.getByIdAsync(id), {
      id,
      name: "Phone",
      appriseUrl: URL,
      scheme: "pover",
      minSeverity: "warning",
      maxPerHour: 10,
      maxBodyLength: 1024,
      enabled: true,
    });
  });

  it("applies column defaults", async function () {
    const [row] = await knex("notification_destinations")
      .insert({
        name: "Defaults",
        apprise_url: encrypt(URL, process.env["ENCRYPTION_KEY"]!),
        scheme: "pover",
      })
      .returning("id");
    created.push(row.id);

    assert.deepInclude(await sprootDB.notificationDestinations.getByIdAsync(row.id), {
      minSeverity: "info",
      maxPerHour: 20,
      maxBodyLength: null,
      enabled: true,
    });
  });

  it("returns a null URL when the stored value was encrypted with another secret", async function () {
    const id = await addAsync();
    await knex("notification_destinations")
      .where("id", id)
      .update({ apprise_url: encrypt(URL, "a different secret") });

    const destination = await sprootDB.notificationDestinations.getByIdAsync(id);
    assert.isNull(destination!.appriseUrl);
    assert.isNull(
      (await sprootDB.notificationDestinations.getAllAsync()).find((d) => d.id === id)!.appriseUrl,
    );
  });

  it("lists destinations in id order", async function () {
    const first = await addAsync({ name: "First" });
    const second = await addAsync({ name: "Second" });

    const ids = (await sprootDB.notificationDestinations.getAllAsync()).map((d) => d.id);
    assert.isBelow(ids.indexOf(first), ids.indexOf(second));
  });

  it("updates only the given fields, and re-encrypts a new URL", async function () {
    const id = await addAsync();

    assert.equal(
      await sprootDB.notificationDestinations.updateAsync(id, {
        name: "Renamed",
        maxBodyLength: null,
      }),
      1,
    );
    assert.deepInclude(await sprootDB.notificationDestinations.getByIdAsync(id), {
      name: "Renamed",
      appriseUrl: URL,
      maxBodyLength: null,
      maxPerHour: 10,
    });

    await sprootDB.notificationDestinations.updateAsync(id, {
      appriseUrl: "ntfys://ntfy.sh/private-topic",
      scheme: "ntfys",
    });
    const [stored] = await knex("notification_destinations").where("id", id);
    assert.notInclude(JSON.stringify(stored), "private-topic");
    assert.deepInclude(await sprootDB.notificationDestinations.getByIdAsync(id), {
      appriseUrl: "ntfys://ntfy.sh/private-topic",
      scheme: "ntfys",
    });
  });

  it("reports whether an update with no changes matched a row", async function () {
    const id = await addAsync();

    assert.equal(await sprootDB.notificationDestinations.updateAsync(id, {}), 1);
    assert.equal(await sprootDB.notificationDestinations.updateAsync(-1, {}), 0);
    assert.equal(await sprootDB.notificationDestinations.updateAsync(-1, { name: "x" }), 0);
  });

  it("deletes a destination and reports missing ones", async function () {
    const id = await addAsync();

    assert.equal(await sprootDB.notificationDestinations.deleteAsync(id), 1);
    assert.isUndefined(await sprootDB.notificationDestinations.getByIdAsync(id));
    assert.equal(await sprootDB.notificationDestinations.deleteAsync(id), 0);
  });
});
