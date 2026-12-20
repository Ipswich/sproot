import { assert } from "chai";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { ISprootDB } from "../database/ISprootDB";
import { NewNotificationDelivery } from "../database/repositories/notifications/INotificationDeliveriesRepository";
import { NotificationDispatcher } from "../notifications/NotificationDispatcher";
import { emptyMessageRenderer, notificationAction } from "./stubs";

const MINUTE = 60_000;

describe("Notification deliveries", function () {
  this.timeout(10000);

  let sprootDB: ISprootDB;
  let automationId: number;
  let actionId: number;
  let destinationId: number;
  let otherDestinationId: number;
  const now = new Date();
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);

  function delivery(fields: Partial<NewNotificationDelivery> = {}): NewNotificationDelivery {
    return {
      notificationDestinationId: destinationId,
      notificationActionId: actionId,
      notificationEpisodeId: null,
      kind: "triggered",
      title: "Cold",
      body: "It is cold",
      severity: "warning",
      status: "pending",
      nextAttemptAt: now,
      createdAt: now,
      ...fields,
    };
  }

  before(() => {
    sprootDB = app.get(DI_KEYS.SprootDB);
  });

  beforeEach(async () => {
    const destination = {
      appriseUrl: "json://localhost/secret",
      scheme: "json",
      minSeverity: "info" as const,
      maxPerHour: 20,
      maxBodyLength: null,
      enabled: true,
    };
    destinationId = await sprootDB.notificationDestinations.addAsync({
      ...destination,
      name: "Delivery test",
    });
    otherDestinationId = await sprootDB.notificationDestinations.addAsync({
      ...destination,
      name: "Delivery test 2",
    });
    automationId = await sprootDB.automations.addAsync("Delivery test", "or");
    actionId = await sprootDB.automations.actions.notification.addAsync(automationId, {
      subject: "Cold",
      content: "It is cold",
      destinationIds: [destinationId],
    });
  });

  afterEach(async () => {
    await sprootDB.automations.deleteAsync(automationId);
    await sprootDB.notificationDestinations.deleteAsync(destinationId);
    await sprootDB.notificationDestinations.deleteAsync(otherDestinationId);
  });

  describe("action destinations", function () {
    it("stores, replaces and clears an action's destinations", async function () {
      const repository = sprootDB.automations.actions.notification;
      const destinationsOf = async () =>
        (await repository.getNotificationActionByIdAsync(actionId))[0]!.destinationIds;

      assert.deepEqual(await destinationsOf(), [destinationId]);

      await repository.updateAsync(actionId, {
        destinationIds: [otherDestinationId, destinationId],
      });
      assert.deepEqual(
        await destinationsOf(),
        [destinationId, otherDestinationId].sort((a, b) => a - b),
      );

      await repository.updateAsync(actionId, { subject: "Colder" });
      assert.lengthOf(await destinationsOf(), 2);

      await repository.updateAsync(actionId, { destinationIds: [] });
      assert.deepEqual(await destinationsOf(), []);
    });

    it("drops a deleted destination from its actions", async function () {
      await sprootDB.notificationDestinations.deleteAsync(destinationId);

      const [action] =
        await sprootDB.automations.actions.notification.getNotificationActionByIdAsync(actionId);
      assert.deepEqual(action!.destinationIds, []);
    });
  });

  describe("outbox", function () {
    it("lists newest first, filtered by destination and status", async function () {
      const older = await sprootDB.notificationDeliveries.addAsync(delivery({ createdAt: ago(2) }));
      const newer = await sprootDB.notificationDeliveries.addAsync(
        delivery({ status: "sent", createdAt: ago(1) }),
      );
      await sprootDB.notificationDeliveries.addAsync(
        delivery({ notificationDestinationId: otherDestinationId }),
      );

      const mine = await sprootDB.notificationDeliveries.getAsync({
        notificationDestinationId: destinationId,
        limit: 10,
      });
      assert.deepEqual(
        mine.map((row) => row.id),
        [newer, older],
      );
      const pending = await sprootDB.notificationDeliveries.getAsync({
        notificationDestinationId: destinationId,
        status: "pending",
        limit: 10,
      });
      assert.deepEqual(
        pending.map((row) => row.id),
        [older],
      );
    });

    it("supersedes only the pending messages of the given kinds for one action and destination", async function () {
      const pending = await sprootDB.notificationDeliveries.addAsync(delivery());
      await sprootDB.notificationDeliveries.addAsync(delivery({ kind: "data_unavailable" }));
      await sprootDB.notificationDeliveries.addAsync(delivery({ status: "sent" }));
      await sprootDB.notificationDeliveries.addAsync(delivery({ status: "sending" }));
      await sprootDB.notificationDeliveries.addAsync(
        delivery({ notificationDestinationId: otherDestinationId }),
      );

      const superseded = await sprootDB.notificationDeliveries.supersedePendingAsync(
        actionId,
        destinationId,
        ["triggered", "renotify"],
      );

      assert.deepEqual(
        superseded.map((row) => [row.id, row.status]),
        [[pending, "superseded"]],
      );
    });

    it("supersedes and finds pending messages of one episode", async function () {
      const episodeId = await sprootDB.notificationEpisodes.openAsync(
        actionId,
        now,
        { allOf: [], anyOf: [], oneOf: [] },
        now,
      );
      const ofEpisode = await sprootDB.notificationDeliveries.addAsync(
        delivery({ notificationEpisodeId: episodeId }),
      );
      const ofNone = await sprootDB.notificationDeliveries.addAsync(delivery());

      assert.isTrue(
        await sprootDB.notificationDeliveries.hasDeliveryAsync(
          actionId,
          destinationId,
          "triggered",
          episodeId,
          ["pending"],
        ),
      );
      assert.isFalse(
        await sprootDB.notificationDeliveries.hasDeliveryAsync(
          actionId,
          destinationId,
          "renotify",
          episodeId,
          ["pending"],
        ),
      );
      assert.deepEqual(
        (
          await sprootDB.notificationDeliveries.supersedePendingAsync(
            actionId,
            destinationId,
            ["triggered"],
            null,
          )
        ).map((row) => row.id),
        [ofNone],
      );
      assert.deepEqual(
        (
          await sprootDB.notificationDeliveries.supersedePendingAsync(
            actionId,
            destinationId,
            ["triggered"],
            episodeId,
          )
        ).map((row) => row.id),
        [ofEpisode],
      );
      assert.isFalse(
        await sprootDB.notificationDeliveries.hasDeliveryAsync(
          actionId,
          destinationId,
          "triggered",
          episodeId,
          ["pending"],
        ),
      );
      assert.isTrue(
        await sprootDB.notificationDeliveries.hasDeliveryAsync(
          actionId,
          destinationId,
          "triggered",
          episodeId,
          ["sent", "superseded"],
        ),
      );
    });

    it("counts pending, sending, sent and failed messages from the last hour toward the cap", async function () {
      for (const status of [
        "pending",
        "sending",
        "sent",
        "failed",
        "superseded",
        "suppressed",
        "cancelled",
      ] as const) {
        await sprootDB.notificationDeliveries.addAsync(delivery({ status, createdAt: ago(10) }));
      }
      await sprootDB.notificationDeliveries.addAsync(
        delivery({ status: "sent", createdAt: ago(61) }),
      );
      await sprootDB.notificationDeliveries.addAsync(
        delivery({ kind: "rate_limited", notificationActionId: null, createdAt: ago(5) }),
      );

      assert.equal(
        await sprootDB.notificationDeliveries.countTowardCapAsync(destinationId, ago(60)),
        4,
      );
      assert.isTrue(
        await sprootDB.notificationDeliveries.hasRateLimitNoticeSinceAsync(destinationId, ago(60)),
      );
      assert.isFalse(
        await sprootDB.notificationDeliveries.hasRateLimitNoticeSinceAsync(destinationId, ago(1)),
      );
    });

    it("claims due messages oldest first and records each outcome", async function () {
      const longAgo = new Date("2000-01-01T00:00:00Z");
      const at = (minutes: number) => new Date(longAgo.getTime() + minutes * MINUTE);
      const first = await sprootDB.notificationDeliveries.addAsync(
        delivery({ nextAttemptAt: at(0) }),
      );
      const second = await sprootDB.notificationDeliveries.addAsync(
        delivery({ nextAttemptAt: at(1) }),
      );
      const third = await sprootDB.notificationDeliveries.addAsync(
        delivery({ nextAttemptAt: at(1) }),
      );
      const fourth = await sprootDB.notificationDeliveries.addAsync(
        delivery({ nextAttemptAt: at(1) }),
      );
      const notDue = await sprootDB.notificationDeliveries.addAsync(
        delivery({ nextAttemptAt: at(5) }),
      );

      const due = await sprootDB.notificationDeliveries.claimDueAsync(at(2), 10);
      assert.deepEqual(
        due.map((row) => [row.id, row.status]),
        [
          [first, "sending"],
          [second, "sending"],
          [third, "sending"],
          [fourth, "sending"],
        ],
      );
      assert.isEmpty(await sprootDB.notificationDeliveries.claimDueAsync(at(2), 10));

      await sprootDB.notificationDeliveries.markSentAsync(first, now, 1);
      await sprootDB.notificationDeliveries.markRetryAsync(second, 2, at(3), "HTTP 424");
      await sprootDB.notificationDeliveries.markFailedAsync(third, 1, "HTTP 400");
      await sprootDB.notificationDeliveries.markCancelledAsync(
        fourth,
        "The destination is disabled.",
      );
      await sprootDB.notificationDeliveries.markSentAsync(notDue, now, 1);

      const rows = await sprootDB.notificationDeliveries.getAsync({
        notificationDestinationId: destinationId,
        limit: 10,
      });
      const byId = new Map(rows.map((row) => [row.id, row]));
      assert.deepInclude(byId.get(first), {
        status: "sent",
        attempts: 1,
        sentAt: now,
        lastError: null,
      });
      assert.deepInclude(byId.get(second), {
        status: "pending",
        attempts: 2,
        nextAttemptAt: at(3),
        lastError: "HTTP 424",
      });
      assert.deepInclude(byId.get(third), { status: "failed", attempts: 1, lastError: "HTTP 400" });
      assert.deepInclude(byId.get(fourth), {
        status: "cancelled",
        lastError: "The destination is disabled.",
      });
      assert.deepInclude(byId.get(notDue), { status: "pending", attempts: 0, sentAt: null });
      assert.deepEqual(
        (await sprootDB.notificationDeliveries.claimDueAsync(at(4), 10)).map((row) => row.id),
        [second],
      );
    });

    it("leaves a superseded message alone when it is marked after being claimed", async function () {
      const longAgo = new Date("2000-01-01T00:00:00Z");
      const id = await sprootDB.notificationDeliveries.addAsync(
        delivery({ nextAttemptAt: longAgo }),
      );
      await sprootDB.notificationDeliveries.supersedePendingAsync(actionId, destinationId, [
        "triggered",
      ]);

      assert.isEmpty(await sprootDB.notificationDeliveries.claimDueAsync(longAgo, 10));
      await sprootDB.notificationDeliveries.markSentAsync(id, now, 1);

      const [row] = await sprootDB.notificationDeliveries.getAsync({
        notificationDestinationId: destinationId,
        limit: 1,
      });
      assert.deepInclude(row, { id, status: "superseded", sentAt: null });
    });

    it("requeues messages left sending", async function () {
      const id = await sprootDB.notificationDeliveries.addAsync(delivery({ status: "sending" }));

      assert.isAtLeast(await sprootDB.notificationDeliveries.requeueSendingAsync(), 1);

      const [row] = await sprootDB.notificationDeliveries.getAsync({
        notificationDestinationId: destinationId,
        limit: 1,
      });
      assert.deepInclude(row, { id, status: "pending" });
    });

    it("expires old pending messages and summarizes failures by destination", async function () {
      const old = await sprootDB.notificationDeliveries.addAsync(delivery({ createdAt: ago(90) }));
      const fresh = await sprootDB.notificationDeliveries.addAsync(delivery({ createdAt: ago(5) }));
      const failed = await sprootDB.notificationDeliveries.addAsync(
        delivery({ status: "sending", createdAt: ago(3) }),
      );
      await sprootDB.notificationDeliveries.markFailedAsync(failed, 1, "HTTP 400");

      const expired = await sprootDB.notificationDeliveries.expirePendingAsync(ago(60));
      assert.include(
        expired.map((row) => row.id),
        old,
      );
      assert.notInclude(
        expired.map((row) => row.id),
        fresh,
      );

      const summary = (await sprootDB.notificationDeliveries.getFailureSummaryAsync(ago(120))).find(
        (row) => row.notificationDestinationId === destinationId,
      );
      assert.equal(summary?.count, 2);
      assert.deepEqual(summary?.lastFailedAt, ago(3));
    });

    it("purges old messages that are neither pending nor sending", async function () {
      const oldSent = await sprootDB.notificationDeliveries.addAsync(
        delivery({ status: "sent", createdAt: new Date(now.getTime() - 31 * 86_400_000) }),
      );
      const oldPending = await sprootDB.notificationDeliveries.addAsync(
        delivery({ createdAt: new Date(now.getTime() - 31 * 86_400_000) }),
      );
      const oldSending = await sprootDB.notificationDeliveries.addAsync(
        delivery({ status: "sending", createdAt: new Date(now.getTime() - 31 * 86_400_000) }),
      );
      const recentSent = await sprootDB.notificationDeliveries.addAsync(
        delivery({ status: "sent" }),
      );

      assert.isAtLeast(await sprootDB.notificationDeliveries.purgeAsync("30 days"), 1);

      const ids = (
        await sprootDB.notificationDeliveries.getAsync({
          notificationDestinationId: destinationId,
          limit: 10,
        })
      ).map((row) => row.id);
      assert.notInclude(ids, oldSent);
      assert.includeMembers(ids, [oldPending, oldSending, recentSent]);
    });

    it("keeps old messages of an episode until the episode ends", async function () {
      const longAgo = new Date(now.getTime() - 40 * 86_400_000);
      const conditions = { allOf: [], anyOf: [], oneOf: [] };
      const episodeId = await sprootDB.notificationEpisodes.openAsync(
        actionId,
        longAgo,
        conditions,
        longAgo,
      );
      const trigger = await sprootDB.notificationDeliveries.addAsync(
        delivery({ notificationEpisodeId: episodeId, status: "sent", createdAt: longAgo }),
      );
      const remaining = async () =>
        (
          await sprootDB.notificationDeliveries.getAsync({
            notificationDestinationId: destinationId,
            limit: 10,
          })
        ).map((row) => row.id);

      await sprootDB.notificationDeliveries.purgeAsync("30 days");
      assert.include(await remaining(), trigger);
      assert.isTrue(
        await sprootDB.notificationDeliveries.hasDeliveryAsync(
          actionId,
          destinationId,
          "triggered",
          episodeId,
          ["sent"],
        ),
      );

      await sprootDB.notificationEpisodes.closeAsync(episodeId, now, conditions, "resolved");
      await sprootDB.notificationDeliveries.purgeAsync("30 days");
      assert.notInclude(await remaining(), trigger);
    });

    it("keeps a delivery when its action is deleted, and deletes it with its destination", async function () {
      const id = await sprootDB.notificationDeliveries.addAsync(delivery({ status: "sent" }));

      await sprootDB.automations.deleteAsync(automationId);
      const [kept] = await sprootDB.notificationDeliveries.getAsync({
        notificationDestinationId: destinationId,
        limit: 1,
      });
      assert.deepInclude(kept, { id, notificationActionId: null });

      await sprootDB.notificationDestinations.deleteAsync(destinationId);
      assert.isEmpty(
        await sprootDB.notificationDeliveries.getAsync({
          notificationDestinationId: destinationId,
          limit: 1,
        }),
      );
    });
  });

  describe("dispatcher", function () {
    it("queues messages inside a transaction, and none when it rolls back", async function () {
      const dispatcher = new NotificationDispatcher(
        () => true,
        emptyMessageRenderer(),
        () => now,
      );
      const message = {
        kind: "triggered" as const,
        action: notificationAction({
          id: actionId,
          automationId,
          subject: "Cold",
          content: "It is cold",
          destinationIds: [destinationId],
        }),
        episodeId: null,
        episode: null,
        automation: {
          automationId,
          automationName: "Delivery test",
          operator: "or" as const,
          conditions: { allOf: [], anyOf: [], oneOf: [] },
        },
        occurredAt: now,
      };

      await sprootDB
        .runInTransactionAsync(async (transaction) => {
          await dispatcher.enqueueAsync(transaction, message);
          throw new Error("roll back");
        })
        .catch(() => undefined);
      assert.isEmpty(
        await sprootDB.notificationDeliveries.getAsync({
          notificationDestinationId: destinationId,
          limit: 10,
        }),
      );

      await sprootDB.runInTransactionAsync((transaction) =>
        dispatcher.enqueueAsync(transaction, message),
      );
      const [queued] = await sprootDB.notificationDeliveries.getAsync({
        notificationDestinationId: destinationId,
        limit: 10,
      });
      assert.deepInclude(queued, {
        notificationActionId: actionId,
        kind: "triggered",
        title: "Cold",
        body: "It is cold",
        status: "pending",
      });
    });
  });
});
