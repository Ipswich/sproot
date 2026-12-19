import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { SDBNotificationDelivery } from "@sproot/common/database/SDBNotificationDelivery";
import { SDBNotificationDestination } from "@sproot/common/database/SDBNotificationDestination";
import type { ISprootDB } from "../../database/ISprootDB";
import { AppriseClient } from "../AppriseClient";
import { NotificationDeliveryWorker, retryDelayMs } from "../NotificationDeliveryWorker";
import { FakeAppriseServer } from "./FakeAppriseServer";

const NOW = new Date("2026-12-19T23:32:00Z");

function delivery(fields: Partial<SDBNotificationDelivery> = {}): SDBNotificationDelivery {
  return {
    id: 1,
    notificationDestinationId: 1,
    notificationActionId: 7,
    notificationEpisodeId: 3,
    kind: "triggered",
    title: "Cold weather",
    body: "It is cold.",
    severity: "warning",
    status: "pending",
    attempts: 0,
    nextAttemptAt: NOW,
    lastError: null,
    createdAt: NOW,
    sentAt: null,
    ...fields,
  };
}

const DESTINATION: SDBNotificationDestination = {
  id: 1,
  name: "Phone",
  appriseUrl: "json://localhost/secret",
  scheme: "json",
  minSeverity: "info",
  maxPerHour: 20,
  maxBodyLength: null,
  enabled: true,
};

describe("NotificationDeliveryWorker.ts", function () {
  const logger = winston.createLogger({ silent: true });
  let apprise: FakeAppriseServer;

  before(async function () {
    apprise = await FakeAppriseServer.startAsync();
  });

  after(async function () {
    await apprise.closeAsync();
  });

  beforeEach(function () {
    apprise.requests.length = 0;
    apprise.notifyStatus = 200;
    apprise.responseDelayMs = 0;
  });

  function setup(
    due: SDBNotificationDelivery[],
    destinations: SDBNotificationDestination[] = [DESTINATION],
    maxDeliveryAge: string | null = "1 hour",
  ) {
    const deliveries = {
      requeueSendingAsync: sinon.stub().resolves(0),
      claimDueAsync: sinon.stub().resolves(due),
      expirePendingAsync: sinon.stub().resolves([]),
      markSentAsync: sinon.stub().resolves(),
      markRetryAsync: sinon.stub().resolves(),
      markFailedAsync: sinon.stub().resolves(),
      markCancelledAsync: sinon.stub().resolves(),
    };
    const db = {
      notificationDeliveries: deliveries,
      notificationDestinations: { getAllAsync: sinon.stub().resolves(destinations) },
      settings: { getAsync: sinon.stub().resolves(maxDeliveryAge) },
    } as unknown as Pick<
      ISprootDB,
      "notificationDeliveries" | "notificationDestinations" | "settings"
    >;
    const worker = new NotificationDeliveryWorker(db, new AppriseClient(apprise.url, 2000), logger);
    return { deliveries, worker };
  }

  it("sends a due message and marks it sent", async function () {
    const { deliveries, worker } = setup([delivery()]);

    await worker.runAsync(NOW);

    assert.lengthOf(apprise.requests, 1);
    assert.deepInclude(apprise.requests[0]!.body as Record<string, unknown>, {
      urls: "json://localhost/secret",
      title: "Cold weather",
      body: "It is cold.",
      type: "warning",
    });
    assert.isTrue(deliveries.markSentAsync.calledOnce);
    assert.deepEqual(deliveries.markSentAsync.firstCall.args.slice(0, 1), [1]);
    assert.equal(deliveries.markSentAsync.firstCall.args[2], 1);
  });

  it("retries a failed attempt later, backing off", async function () {
    apprise.notifyStatus = 424;
    const { deliveries, worker } = setup([delivery({ attempts: 2 })]);

    await worker.runAsync(NOW);

    const [id, attempts, nextAttemptAt, error] = deliveries.markRetryAsync.firstCall.args;
    assert.equal(id, 1);
    assert.equal(attempts, 3);
    assert.deepEqual(nextAttemptAt, new Date(NOW.getTime() + 120_000));
    assert.equal(error, "Apprise could not deliver the notification (HTTP 424).");
    assert.isTrue(deliveries.markSentAsync.notCalled);
  });

  it("fails a message at once when Apprise rejects the URL", async function () {
    apprise.notifyStatus = 400;
    const { deliveries, worker } = setup([delivery()]);

    await worker.runAsync(NOW);

    assert.deepEqual(deliveries.markFailedAsync.firstCall.args, [
      1,
      1,
      "Apprise rejected the destination URL (HTTP 400).",
    ]);
    assert.notInclude(deliveries.markFailedAsync.firstCall.args[2], "secret");
  });

  it("cancels a message whose destination is disabled or deleted, without sending", async function () {
    const { deliveries, worker } = setup(
      [
        delivery({ id: 1, notificationDestinationId: 1 }),
        delivery({ id: 2, notificationDestinationId: 9 }),
      ],
      [{ ...DESTINATION, enabled: false }],
    );

    await worker.runAsync(NOW);

    assert.isEmpty(apprise.requests);
    assert.isTrue(deliveries.markFailedAsync.notCalled);
    assert.sameDeepMembers(
      deliveries.markCancelledAsync.getCalls().map((call) => call.args),
      [
        [1, "The destination is disabled."],
        [2, "The destination was deleted."],
      ],
    );
  });

  it("fails a message whose destination must be entered again, without sending", async function () {
    const { deliveries, worker } = setup([delivery()], [{ ...DESTINATION, appriseUrl: null }]);

    await worker.runAsync(NOW);

    assert.isEmpty(apprise.requests);
    assert.deepEqual(deliveries.markFailedAsync.firstCall.args, [
      1,
      0,
      "The destination's Apprise URL could not be decrypted and must be entered again.",
    ]);
  });

  it("requeues messages left sending on its first run only", async function () {
    const { deliveries, worker } = setup([]);

    await worker.runAsync(NOW);
    await worker.runAsync(NOW);

    assert.isTrue(deliveries.requeueSendingAsync.calledOnce);
    assert.isTrue(deliveries.requeueSendingAsync.calledBefore(deliveries.claimDueAsync));
  });

  it("sends to each destination in parallel, one message at a time per destination", async function () {
    apprise.responseDelayMs = 100;
    const { deliveries, worker } = setup(
      [
        delivery({ id: 1, notificationDestinationId: 1, title: "a1" }),
        delivery({ id: 2, notificationDestinationId: 1, title: "a2" }),
        delivery({ id: 3, notificationDestinationId: 2, title: "b1" }),
        delivery({ id: 4, notificationDestinationId: 2, title: "b2" }),
      ],
      [DESTINATION, { ...DESTINATION, id: 2 }],
    );

    await worker.runAsync(NOW);

    const titles = apprise.requests.map(
      (request) => (request.body as Record<string, unknown>)["title"],
    );
    assert.sameMembers(titles.slice(0, 2), ["a1", "b1"]);
    assert.sameMembers(titles.slice(2), ["a2", "b2"]);
    assert.equal(deliveries.markSentAsync.callCount, 4);
  });

  it("expires messages older than the maximum delivery age before sending", async function () {
    const { deliveries, worker } = setup([]);

    await worker.runAsync(NOW);

    assert.deepEqual(deliveries.expirePendingAsync.firstCall.args, [
      new Date(NOW.getTime() - 3_600_000),
    ]);
    assert.isTrue(deliveries.expirePendingAsync.calledBefore(deliveries.claimDueAsync));
  });

  it("expires nothing when there is no maximum delivery age", async function () {
    const { deliveries, worker } = setup([], [DESTINATION], null);

    await worker.runAsync(NOW);

    assert.isTrue(deliveries.expirePendingAsync.notCalled);
  });

  it("doubles the retry delay from 30 seconds up to 15 minutes", function () {
    assert.deepEqual(
      [1, 2, 3, 5, 6, 10].map(retryDelayMs),
      [30_000, 60_000, 120_000, 480_000, 900_000, 900_000],
    );
  });
});
