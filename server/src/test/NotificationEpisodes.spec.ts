import { assert } from "chai";
import { Knex } from "knex";
import { IConditionEvaluations } from "@sproot/common/automation/IAutomationEventPayload";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { ISprootDB } from "../database/ISprootDB";

const CONDITIONS: IConditionEvaluations = {
  allOf: [
    {
      condition: {
        kind: "sensor",
        id: 1,
        sensorId: 1,
        readingType: ReadingType.temperature,
        operator: "less",
        comparisonValue: 2,
        comparisonLookback: null,
      },
      result: true,
      observedValue: 1.2,
      observedAt: "2026-12-19T23:31:45.000Z",
    },
  ],
  anyOf: [],
  oneOf: [],
};

const at = (iso: string) => new Date(iso);

describe("Notification episodes", function () {
  this.timeout(10000);

  let knex: Knex;
  let sprootDB: ISprootDB;
  let automationId: number;
  let actionId: number;

  before(() => {
    knex = app.get(DI_KEYS.KnexConnection);
    sprootDB = app.get(DI_KEYS.SprootDB);
  });

  beforeEach(async () => {
    automationId = await sprootDB.automations.addAsync("Episode test", "or");
    actionId = await sprootDB.automations.actions.notification.addAsync(automationId, {
      subject: "Cold",
      content: "It is cold",
    });
  });

  afterEach(async () => {
    await sprootDB.automations.deleteAsync(automationId);
  });

  describe("notification action settings", function () {
    it("gives new actions the default settings", async function () {
      const [action] =
        await sprootDB.automations.actions.notification.getNotificationActionByIdAsync(actionId);
      assert.deepEqual(action, {
        id: actionId,
        automationId,
        subject: "Cold",
        content: "It is cold",
        resolveContent: null,
        severity: "warning",
        notifyOnResolve: true,
        triggerDelaySeconds: 0,
        resolveDelaySeconds: 60,
        cooldownSeconds: 300,
        renotifySeconds: null,
        destinationIds: [],
      });
    });

    it("changes only the settings given, and reports missing actions", async function () {
      const repository = sprootDB.automations.actions.notification;
      assert.equal(
        await repository.updateAsync(actionId, { severity: "failure", renotifySeconds: 3600 }),
        1,
      );
      const [action] = await repository.getNotificationActionByIdAsync(actionId);
      assert.include(action, {
        subject: "Cold",
        severity: "failure",
        renotifySeconds: 3600,
        cooldownSeconds: 300,
      });

      assert.equal(await repository.updateAsync(actionId, {}), 1);
      assert.equal(await repository.updateAsync(2_000_000, {}), 0);
      assert.equal(await repository.updateAsync(2_000_000, { subject: "x" }), 0);
    });

    it("stores and clears a resolve template", async function () {
      const repository = sprootDB.automations.actions.notification;
      const resolveContentOf = async () =>
        (await repository.getNotificationActionByIdAsync(actionId))[0]!.resolveContent;

      await repository.updateAsync(actionId, { resolveContent: "Warm again after {{duration}}" });
      assert.equal(await resolveContentOf(), "Warm again after {{duration}}");

      await repository.updateAsync(actionId, { resolveContent: null });
      assert.isNull(await resolveContentOf());
    });

    it("stores when a data unavailable message was sent", async function () {
      const repository = sprootDB.automations.actions.notification;
      const notifiedAt = at("2026-12-20T01:00:00Z");

      await repository.setDataUnavailableNotifiedAtAsync(actionId, notifiedAt);
      assert.deepEqual(
        (await repository.getDataUnavailableNotifiedAtAsync()).get(actionId),
        notifiedAt,
      );

      await repository.setDataUnavailableNotifiedAtAsync(actionId, null);
      assert.isFalse((await repository.getDataUnavailableNotifiedAtAsync()).has(actionId));
    });
  });

  it("opens an episode with its trigger values, and closes it with its resolve values", async function () {
    const episodes = sprootDB.notificationEpisodes;
    const id = await episodes.openAsync(
      actionId,
      at("2026-12-19T23:32:00Z"),
      CONDITIONS,
      at("2026-12-19T23:37:00Z"),
    );
    await episodes.updateAsync(id, { unknownSince: at("2026-12-20T01:00:00Z") });

    const [open] = await episodes.getAsync({ notificationActionId: actionId, limit: 10 });
    assert.deepEqual(open, {
      id,
      notificationActionId: actionId,
      triggeredAt: at("2026-12-19T23:32:00Z"),
      triggerConditions: CONDITIONS,
      notifiedAt: at("2026-12-19T23:37:00Z"),
      lastNotifiedAt: at("2026-12-19T23:37:00Z"),
      resolvedAt: null,
      resolveConditions: null,
      endReason: null,
      unknownSince: at("2026-12-20T01:00:00Z"),
    });
    assert.include(
      (await episodes.getOpenAsync()).map((episode) => episode.id),
      id,
    );

    await episodes.closeAsync(id, at("2026-12-20T07:53:00Z"), CONDITIONS, "resolved");

    const [closed] = await episodes.getAsync({ notificationActionId: actionId, limit: 10 });
    assert.deepInclude(closed, {
      resolvedAt: at("2026-12-20T07:53:00Z"),
      resolveConditions: CONDITIONS,
      endReason: "resolved",
      unknownSince: null,
    });
    assert.notInclude(
      (await episodes.getOpenAsync()).map((episode) => episode.id),
      id,
    );
  });

  it("allows one open episode per action", async function () {
    const episodes = sprootDB.notificationEpisodes;
    const first = await episodes.openAsync(actionId, at("2026-12-19T00:00:00Z"), CONDITIONS, null);

    let rejected = false;
    try {
      await episodes.openAsync(actionId, at("2026-12-19T01:00:00Z"), CONDITIONS, null);
    } catch {
      rejected = true;
    }
    assert.isTrue(rejected);

    await episodes.closeAsync(first, at("2026-12-19T02:00:00Z"), null, "automation_disabled");
    await episodes.openAsync(actionId, at("2026-12-19T03:00:00Z"), CONDITIONS, null);
  });

  it("filters episodes, newest first, and gives each action's last trigger message", async function () {
    const episodes = sprootDB.notificationEpisodes;
    const older = await episodes.openAsync(
      actionId,
      at("2026-12-18T00:00:00Z"),
      CONDITIONS,
      at("2026-12-18T00:00:00Z"),
    );
    await episodes.closeAsync(older, at("2026-12-18T01:00:00Z"), CONDITIONS, "resolved");
    const newer = await episodes.openAsync(actionId, at("2026-12-19T00:00:00Z"), CONDITIONS, null);

    const ids = async (query: { open?: boolean; limit?: number }) =>
      (await episodes.getAsync({ notificationActionId: actionId, limit: 10, ...query })).map(
        (episode) => episode.id,
      );
    assert.deepEqual(await ids({}), [newer, older]);
    assert.deepEqual(await ids({ open: true }), [newer]);
    assert.deepEqual(await ids({ open: false }), [older]);
    assert.deepEqual(await ids({ limit: 1 }), [newer]);

    assert.deepEqual(
      (await episodes.getLastNotifiedAtAsync()).get(actionId),
      at("2026-12-18T00:00:00Z"),
    );
  });

  it("purges only closed episodes older than the retention", async function () {
    const episodes = sprootDB.notificationEpisodes;
    const old = await episodes.openAsync(actionId, at("2020-01-01T00:00:00Z"), CONDITIONS, null);
    await episodes.closeAsync(old, at("2020-01-02T00:00:00Z"), null, "resolved");
    const recent = await episodes.openAsync(actionId, new Date(), CONDITIONS, null);
    await episodes.closeAsync(recent, new Date(), null, "resolved");
    const openOld = await episodes.openAsync(
      actionId,
      at("2020-01-01T00:00:00Z"),
      CONDITIONS,
      null,
    );

    assert.isAtLeast(await episodes.purgeClosedAsync("90 days"), 1);

    const remaining = (await episodes.getAsync({ notificationActionId: actionId, limit: 10 })).map(
      (episode) => episode.id,
    );
    assert.sameMembers(remaining, [recent, openOld]);
  });

  it("deletes an action's episodes with the action", async function () {
    const id = await sprootDB.notificationEpisodes.openAsync(
      actionId,
      new Date(),
      CONDITIONS,
      null,
    );

    await sprootDB.automations.actions.notification.deleteAsync(actionId);

    assert.isEmpty(await knex("notification_episodes").where("id", id));
  });

  it("rolls back episode changes when a transaction fails", async function () {
    let failed = false;
    try {
      await sprootDB.runInTransactionAsync(async (transaction) => {
        await transaction.notificationEpisodes.openAsync(actionId, new Date(), CONDITIONS, null);
        await transaction.notificationActions.setDataUnavailableNotifiedAtAsync(
          actionId,
          new Date(),
        );
        throw new Error("rollback");
      });
    } catch {
      failed = true;
    }

    assert.isTrue(failed);
    assert.isEmpty(
      await sprootDB.notificationEpisodes.getAsync({ notificationActionId: actionId, limit: 10 }),
    );
    assert.isFalse(
      (await sprootDB.automations.actions.notification.getDataUnavailableNotifiedAtAsync()).has(
        actionId,
      ),
    );
  });
});
