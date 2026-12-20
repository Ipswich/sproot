import { assert } from "chai";
import { SDBNotificationDelivery } from "@sproot/common/database/SDBNotificationDelivery";
import { SDBNotificationDestination } from "@sproot/common/database/SDBNotificationDestination";
import type { ISprootTransaction } from "../../database/ISprootDB";
import type { NewNotificationDelivery } from "../../database/repositories/notifications/INotificationDeliveriesRepository";
import { NotificationMessage } from "../../automation/notifications/NotificationSink";
import { emptyMessageRenderer, notificationAction } from "../../test/stubs";
import { NotificationDispatcher } from "../NotificationDispatcher";

const NOW = new Date("2026-12-19T23:32:00Z");

function destination(fields: Partial<SDBNotificationDestination> & { id: number }) {
  return {
    name: `Destination ${fields.id}`,
    appriseUrl: "json://localhost",
    scheme: "json",
    minSeverity: "info",
    maxPerHour: 20,
    maxBodyLength: null,
    enabled: true,
    ...fields,
  } as SDBNotificationDestination;
}

/** An outbox kept in memory, implementing the queries the dispatcher uses. */
class FakeOutbox {
  rows: SDBNotificationDelivery[] = [];

  async addAsync(delivery: NewNotificationDelivery): Promise<number> {
    const id = this.rows.length + 1;
    this.rows.push({ ...delivery, id, attempts: 0, lastError: null, sentAt: null });
    return id;
  }

  async supersedePendingAsync(
    actionId: number,
    destinationId: number,
    kinds: string[],
    episodeId?: number | null,
  ) {
    const pending = this.rows.filter(
      (row) =>
        row.notificationActionId === actionId &&
        row.notificationDestinationId === destinationId &&
        row.status === "pending" &&
        kinds.includes(row.kind) &&
        (episodeId === undefined || row.notificationEpisodeId === episodeId),
    );
    pending.forEach((row) => (row.status = "superseded"));
    return pending;
  }

  async hasDeliveryAsync(
    actionId: number,
    destinationId: number,
    kind: string,
    episodeId: number | null,
    statuses: string[],
  ) {
    return this.rows.some(
      (row) =>
        row.notificationActionId === actionId &&
        row.notificationDestinationId === destinationId &&
        statuses.includes(row.status) &&
        row.kind === kind &&
        row.notificationEpisodeId === episodeId,
    );
  }

  async countTowardCapAsync(destinationId: number, since: Date) {
    return this.rows.filter(
      (row) =>
        row.notificationDestinationId === destinationId &&
        ["pending", "sending", "sent", "failed"].includes(row.status) &&
        row.kind !== "rate_limited" &&
        row.createdAt >= since,
    ).length;
  }

  async hasRateLimitNoticeSinceAsync(destinationId: number, since: Date) {
    return this.rows.some(
      (row) =>
        row.notificationDestinationId === destinationId &&
        row.kind === "rate_limited" &&
        row.createdAt >= since,
    );
  }

  summary() {
    return this.rows.map((row) => `${row.notificationDestinationId}:${row.kind}:${row.status}`);
  }
}

function setup(destinations: SDBNotificationDestination[], enabled = true) {
  const outbox = new FakeOutbox();
  const transaction = {
    notificationDestinations: { getAllAsync: async () => destinations },
    notificationDeliveries: outbox,
  } as unknown as ISprootTransaction;
  const dispatcher = new NotificationDispatcher(
    () => enabled,
    emptyMessageRenderer(),
    () => NOW,
  );
  return {
    outbox,
    send: (message: NotificationMessage) => dispatcher.enqueueAsync(transaction, message),
  };
}

function message(
  kind: NotificationMessage["kind"],
  destinationIds: number[],
  fields: Partial<NotificationMessage> = {},
): NotificationMessage {
  return {
    kind,
    action: notificationAction({
      id: 7,
      automationId: 1,
      subject: "Cold weather",
      content: "x".repeat(300),
      severity: "warning",
      destinationIds,
    }),
    episodeId: 3,
    episode: null,
    automation: {
      automationId: 1,
      automationName: "Cold",
      operator: "or",
      conditions: { allOf: [], anyOf: [], oneOf: [] },
    },
    occurredAt: NOW,
    ...fields,
  };
}

describe("NotificationDispatcher.ts", function () {
  it("queues one pending message per destination, truncated to its length", async function () {
    const { outbox, send } = setup([
      destination({ id: 1, scheme: "twilio" }),
      destination({ id: 2, maxBodyLength: 50 }),
      destination({ id: 3 }),
    ]);

    await send(message("triggered", [1, 2]));

    assert.deepEqual(outbox.summary(), ["1:triggered:pending", "2:triggered:pending"]);
    const [sms, limited] = outbox.rows;
    assert.lengthOf(Array.from(sms!.body), 160);
    assert.isTrue(sms!.body.endsWith("…"));
    assert.lengthOf(limited!.body, 50);
    assert.deepInclude(sms, {
      notificationActionId: 7,
      notificationEpisodeId: 3,
      title: "Cold weather",
      severity: "warning",
      nextAttemptAt: NOW,
      createdAt: NOW,
    });
  });

  it("queues nothing while delivery is disabled or the action has no destinations", async function () {
    const disabled = setup([destination({ id: 1 })], false);
    await disabled.send(message("triggered", [1]));
    assert.isEmpty(disabled.outbox.rows);

    const inAppOnly = setup([destination({ id: 1 })]);
    await inAppOnly.send(message("triggered", []));
    assert.isEmpty(inAppOnly.outbox.rows);
  });

  it("skips disabled destinations and those whose minimum the message does not meet", async function () {
    const { outbox, send } = setup([
      destination({ id: 1, enabled: false }),
      destination({ id: 2, minSeverity: "failure" }),
      destination({ id: 3, minSeverity: "warning" }),
    ]);

    await send(message("triggered", [1, 2, 3]));
    await send(message("resolved", [1, 2, 3]));

    assert.deepEqual(outbox.summary(), ["3:triggered:superseded", "3:resolved:superseded"]);
  });

  it("drops a data restored message along with the unsent data unavailable one", async function () {
    const { outbox, send } = setup([destination({ id: 1 })]);

    await send(message("data_unavailable", [1]));
    await send(message("data_restored", [1], { episodeId: null }));

    assert.deepEqual(outbox.summary(), [
      "1:data_unavailable:superseded",
      "1:data_restored:superseded",
    ]);
  });

  it("sends data restored when data unavailable has already gone out", async function () {
    const { outbox, send } = setup([destination({ id: 1 })]);

    await send(message("data_unavailable", [1]));
    outbox.rows[0]!.status = "sent";
    await send(message("data_restored", [1]));

    assert.deepEqual(outbox.summary(), ["1:data_unavailable:sent", "1:data_restored:pending"]);
  });

  it("never replaces an unsent trigger with a data notice", async function () {
    const { outbox, send } = setup([destination({ id: 1 })]);

    await send(message("triggered", [1]));
    await send(message("data_unavailable", [1]));
    await send(message("data_restored", [1]));

    assert.deepEqual(outbox.summary(), [
      "1:triggered:pending",
      "1:data_unavailable:superseded",
      "1:data_restored:superseded",
    ]);
  });

  it("replaces an unsent reminder with a newer one, and drops a reminder while the trigger is unsent", async function () {
    const { outbox, send } = setup([destination({ id: 1 })]);

    await send(message("triggered", [1]));
    await send(message("renotify", [1]));
    outbox.rows[0]!.status = "sent";
    await send(message("renotify", [1]));
    await send(message("renotify", [1]));

    assert.deepEqual(outbox.summary(), [
      "1:triggered:sent",
      "1:renotify:superseded",
      "1:renotify:superseded",
      "1:renotify:pending",
    ]);
  });

  it("replaces only the unsent messages of the resolve's own episode", async function () {
    const { outbox, send } = setup([destination({ id: 1 })]);

    await send(message("triggered", [1], { episodeId: 2 }));
    await send(message("triggered", [1], { episodeId: 3 }));
    outbox.rows[1]!.status = "sent";
    await send(message("renotify", [1], { episodeId: 3 }));
    await send(message("resolved", [1], { episodeId: 3 }));

    assert.deepEqual(outbox.summary(), [
      "1:triggered:pending",
      "1:triggered:sent",
      "1:renotify:superseded",
      "1:resolved:pending",
    ]);
  });

  it("drops a resolve along with the unsent trigger of its episode", async function () {
    const { outbox, send } = setup([destination({ id: 1 })]);

    await send(message("triggered", [1]));
    await send(message("resolved", [1]));

    assert.deepEqual(outbox.summary(), ["1:triggered:superseded", "1:resolved:superseded"]);
  });

  it("drops a resolve whose trigger never reached the destination", async function () {
    for (const status of ["suppressed", "failed", "expired", "cancelled"] as const) {
      const { outbox, send } = setup([destination({ id: 1 })]);

      await send(message("triggered", [1]));
      outbox.rows[0]!.status = status;
      await send(message("resolved", [1]));

      assert.deepEqual(outbox.summary(), [`1:triggered:${status}`, "1:resolved:superseded"]);
    }

    const { outbox, send } = setup([destination({ id: 1 })]);
    await send(message("resolved", [1]));
    assert.deepEqual(outbox.summary(), ["1:resolved:superseded"]);
  });

  it("chooses destinations for data notices by the action's severity", async function () {
    const { outbox, send } = setup([
      destination({ id: 1, minSeverity: "failure" }),
      destination({ id: 2, minSeverity: "warning" }),
    ]);
    const withSeverity = (kind: NotificationMessage["kind"], severity: "info" | "failure") => {
      const sent = message(kind, [1, 2], { episodeId: null });
      sent.action = { ...sent.action, severity };
      return sent;
    };

    await send(withSeverity("data_unavailable", "failure"));
    await send(withSeverity("data_unavailable", "info"));

    assert.deepEqual(outbox.summary(), [
      "1:data_unavailable:pending",
      "2:data_unavailable:pending",
    ]);
  });

  it("skips destinations whose address must be entered again", async function () {
    const { outbox, send } = setup([
      destination({ id: 1, appriseUrl: null }),
      destination({ id: 2 }),
    ]);

    await send(message("triggered", [1, 2]));

    assert.deepEqual(outbox.summary(), ["2:triggered:pending"]);
  });

  it("sends a resolve when its trigger has already gone out or is being sent", async function () {
    for (const status of ["sent", "sending"] as const) {
      const { outbox, send } = setup([destination({ id: 1 })]);

      await send(message("triggered", [1]));
      outbox.rows[0]!.status = status;
      await send(message("resolved", [1]));

      assert.deepEqual(outbox.summary(), [`1:triggered:${status}`, "1:resolved:pending"]);
    }
  });

  it("suppresses messages over the hourly cap and sends one notice that it was reached", async function () {
    const { outbox, send } = setup([destination({ id: 1, maxPerHour: 2, name: "Phone" })]);

    for (let episodeId = 1; episodeId <= 4; episodeId++) {
      await send(message("triggered", [1], { episodeId }));
      outbox.rows.filter((row) => row.status === "pending").forEach((row) => (row.status = "sent"));
    }

    assert.deepEqual(outbox.summary(), [
      "1:triggered:sent",
      "1:triggered:sent",
      "1:triggered:suppressed",
      "1:rate_limited:sent",
      "1:triggered:suppressed",
    ]);
    const notice = outbox.rows[3]!;
    assert.deepInclude(notice, {
      notificationActionId: null,
      notificationEpisodeId: null,
      severity: "warning",
      title: "Sproot: notification limit reached",
    });
    assert.include(notice.body, "Phone reached its limit of 2 notifications an hour.");
  });
});
