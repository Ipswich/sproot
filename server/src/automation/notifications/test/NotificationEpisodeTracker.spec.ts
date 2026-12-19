import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { IAutomationEventPayload } from "@sproot/common/automation/IAutomationEventPayload";
import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import { SDBNotificationEpisode } from "@sproot/common/database/SDBNotificationEpisode";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { NOTIFICATION_STARTUP_GRACE_MS } from "@sproot/common/utility/Constants";
import type { ISprootDB, ISprootTransaction } from "../../../database/ISprootDB";
import { MemoryEventBus } from "../../../eventbus/MemoryEventBus";
import { AutomationsEvaluatedEvent } from "../../../eventbus/events/automations/AutomationsEvaluatedEvent";
import {
  NotificationActionAddedEvent,
  NotificationActionDeletedEvent,
  NotificationActionUpdatedEvent,
} from "../../../eventbus/events/actions/NotificationActionEvents";
import { createEvent } from "../../../eventbus/IEventBus";
import { Events } from "../../../eventbus/events/Events";
import { notificationAction } from "../../../test/stubs";
import { NotificationEpisodeTracker } from "../NotificationEpisodeTracker";
import { INotificationSink, NotificationMessage } from "../NotificationSink";

const STARTED_AT = Date.parse("2026-12-19T23:00:00Z");
/** Seconds after startup, past the startup grace period. */
const at = (seconds: number) =>
  new Date(STARTED_AT + NOTIFICATION_STARTUP_GRACE_MS + seconds * 1000);

function automation(
  automationId: number,
  observedAt: Date | null,
  result: boolean,
): IAutomationEventPayload {
  return {
    automationId,
    automationName: `Automation ${automationId}`,
    operator: "or",
    conditions: {
      allOf: [],
      anyOf: [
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
          result,
          observedValue: observedAt == null ? null : 1,
          observedAt: observedAt?.toISOString() ?? null,
        },
      ],
      oneOf: [],
    },
  };
}

/** An evaluation in which each listed automation is triggered (true) or clear (false), with current data. */
function evaluation(occurredAt: Date, automations: Record<number, boolean | "missing">) {
  const evaluated = new Map<number, IAutomationEventPayload>();
  const triggered = new Map<number, IAutomationEventPayload>();
  for (const [id, state] of Object.entries(automations)) {
    const payload = automation(Number(id), state === "missing" ? null : occurredAt, state === true);
    evaluated.set(Number(id), payload);
    if (state === true) {
      triggered.set(Number(id), payload);
    }
  }
  return new AutomationsEvaluatedEvent({ triggered, evaluated }, occurredAt);
}

function createFakeDb(
  actions: SDBNotificationAction[],
  openEpisodes: SDBNotificationEpisode[] = [],
) {
  const episodes = {
    getOpenAsync: sinon.stub().resolves(openEpisodes),
    getLastNotifiedAtAsync: sinon.stub().resolves(new Map()),
    openAsync: sinon.stub().resolves(11),
    updateAsync: sinon.stub().resolves(),
    closeAsync: sinon.stub().resolves(),
  };
  const notification = {
    getAllAsync: sinon.stub().resolves(actions),
    getDataUnavailableNotifiedAtAsync: sinon.stub().resolves(new Map()),
    setDataUnavailableNotifiedAtAsync: sinon.stub().resolves(),
  };
  const settings = { getAsync: sinon.stub().resolves("10 minutes") };
  const transaction = {
    notificationEpisodes: episodes,
    notificationActions: notification,
  } as unknown as ISprootTransaction;
  const db = {
    automations: { actions: { notification } },
    notificationEpisodes: episodes,
    settings,
    runInTransactionAsync: sinon
      .stub()
      .callsFake((work: (transaction: ISprootTransaction) => Promise<unknown>) =>
        work(transaction),
      ),
  } as unknown as Pick<
    ISprootDB,
    "automations" | "notificationEpisodes" | "settings" | "runInTransactionAsync"
  >;
  return { db, episodes, notification, settings };
}

class RecordingSink implements INotificationSink {
  messages: NotificationMessage[] = [];
  failNext = false;

  async enqueueAsync(
    _transaction: ISprootTransaction,
    message: NotificationMessage,
  ): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("sink failed");
    }
    this.messages.push(message);
  }

  get kinds(): string[] {
    return this.messages.map((message) => `${message.action.id}:${message.kind}`);
  }
}

describe("NotificationEpisodeTracker.ts tests", () => {
  const logger = winston.createLogger({ silent: true });
  let eventBus: MemoryEventBus;
  let sink: RecordingSink;

  beforeEach(() => {
    eventBus = new MemoryEventBus(logger);
    sink = new RecordingSink();
  });

  let currentTracker: NotificationEpisodeTracker | null = null;

  async function createTrackerAsync(db: ReturnType<typeof createFakeDb>["db"]) {
    currentTracker = await NotificationEpisodeTracker.createInstanceAsync(
      db,
      eventBus,
      sink,
      logger,
      new Date(STARTED_AT),
    );
    return currentTracker;
  }

  /** Publishes an event and waits for the tracker to finish the work it queued. */
  async function publishAsync(event: Parameters<MemoryEventBus["publishAsync"]>[0]) {
    await eventBus.publishAsync(event);
    await currentTracker!.whenIdleAsync();
  }

  it("opens and persists an episode when its automation triggers, and sends the trigger", async () => {
    const { db, episodes } = createFakeDb([notificationAction({ id: 1, automationId: 5 })]);
    using tracker = await createTrackerAsync(db);

    await publishAsync(evaluation(at(0), { 5: true }));

    assert.isTrue(episodes.openAsync.calledOnce);
    const [actionId, triggeredAt, conditions, notifiedAt] = episodes.openAsync.firstCall.args;
    assert.equal(actionId, 1);
    assert.deepEqual(triggeredAt, at(0));
    assert.deepEqual(conditions, automation(5, at(0), true).conditions);
    assert.deepEqual(notifiedAt, at(0));
    assert.deepEqual(sink.kinds, ["1:triggered"]);
    assert.equal(sink.messages[0]!.episodeId, 11);
    assert.deepEqual(sink.messages[0]!.episode, {
      triggeredAt: at(0),
      triggerConditions: automation(5, at(0), true).conditions,
      resolvedAt: null,
      resolveConditions: null,
    });
    assert.equal(sink.messages[0]!.automation.automationId, 5);
    assert.equal(tracker.openEpisodeFor(1)!.id, 11);
  });

  it("continues an episode open before a restart and closes it when the automation clears", async () => {
    const { db, episodes } = createFakeDb(
      [notificationAction({ id: 1, automationId: 5, resolveDelaySeconds: 0 })],
      [
        {
          id: 7,
          notificationActionId: 1,
          triggeredAt: new Date(STARTED_AT - 3_600_000),
          triggerConditions: automation(5, new Date(STARTED_AT - 3_600_000), true).conditions,
          notifiedAt: new Date(STARTED_AT - 3_600_000),
          lastNotifiedAt: new Date(STARTED_AT - 3_600_000),
          resolvedAt: null,
          resolveConditions: null,
          endReason: null,
          unknownSince: null,
        },
      ],
    );
    using tracker = await createTrackerAsync(db);
    assert.equal(tracker.openEpisodeFor(1)!.id, 7);

    await publishAsync(evaluation(at(0), { 5: false }));

    assert.isTrue(episodes.closeAsync.calledOnceWith(7, at(0)));
    assert.equal(episodes.closeAsync.firstCall.args[3], "resolved");
    assert.deepEqual(sink.kinds, ["1:resolved"]);
    assert.equal(sink.messages[0]!.episodeId, 7);
    assert.deepEqual(sink.messages[0]!.episode, {
      triggeredAt: new Date(STARTED_AT - 3_600_000),
      triggerConditions: automation(5, new Date(STARTED_AT - 3_600_000), true).conditions,
      resolvedAt: at(0),
      resolveConditions: automation(5, at(0), false).conditions,
    });
    assert.isNull(tracker.openEpisodeFor(1));
  });

  it("ignores an evaluation no newer than one already handled", async () => {
    const { db, episodes } = createFakeDb([notificationAction({ id: 1, automationId: 5 })]);
    using _tracker = await createTrackerAsync(db);

    await publishAsync(evaluation(at(10), { 5: false }));
    await publishAsync(evaluation(at(5), { 5: true }));
    await publishAsync(evaluation(at(10), { 5: true }));

    assert.isTrue(episodes.openAsync.notCalled);
    assert.deepEqual(sink.kinds, []);
  });

  it("does not hold up the publisher, and handles only the latest evaluation that arrived meanwhile", async () => {
    const { db, episodes } = createFakeDb([
      notificationAction({ id: 1, automationId: 5, resolveDelaySeconds: 0 }),
    ]);
    let releaseOpen: () => void = () => {};
    episodes.openAsync.callsFake(
      () => new Promise<number>((resolve) => (releaseOpen = () => resolve(11))),
    );
    using tracker = await createTrackerAsync(db);

    await eventBus.publishAsync(evaluation(at(0), { 5: true }));
    await new Promise((resolve) => setImmediate(resolve));
    assert.isTrue(episodes.openAsync.calledOnce);
    assert.deepEqual(sink.kinds, []);

    await eventBus.publishAsync(evaluation(at(1), { 5: false }));
    await eventBus.publishAsync(evaluation(at(2), { 5: true }));
    releaseOpen();
    await tracker.whenIdleAsync();

    assert.isTrue(episodes.closeAsync.notCalled);
    assert.isTrue(episodes.openAsync.calledOnce);
    assert.deepEqual(sink.kinds, ["1:triggered"]);
    assert.equal(tracker.openEpisodeFor(1)!.id, 11);
  });

  it("closes an episode silently when its automation is no longer evaluated", async () => {
    const { db, episodes } = createFakeDb([notificationAction({ id: 1, automationId: 5 })]);
    using tracker = await createTrackerAsync(db);

    await publishAsync(evaluation(at(0), { 5: true }));
    await publishAsync(evaluation(at(1), {}));

    assert.isTrue(episodes.closeAsync.calledOnceWith(11, at(1), null, "automation_disabled"));
    assert.deepEqual(sink.kinds, ["1:triggered"]);
    assert.isNull(tracker.openEpisodeFor(1));
  });

  it("keeps its state and sends nothing when persisting fails, then retries", async () => {
    const { db, episodes } = createFakeDb([notificationAction({ id: 1, automationId: 5 })]);
    episodes.openAsync.onFirstCall().rejects(new Error("database down"));
    using tracker = await createTrackerAsync(db);

    await publishAsync(evaluation(at(0), { 5: true }));
    assert.deepEqual(sink.kinds, []);
    assert.isNull(tracker.openEpisodeFor(1));

    await publishAsync(evaluation(at(1), { 5: true }));
    assert.isTrue(episodes.openAsync.calledTwice);
    assert.deepEqual(episodes.openAsync.secondCall.args[1], at(0));
    assert.deepEqual(sink.kinds, ["1:triggered"]);
  });

  it("adopts a stored open episode it did not know about when opening one fails, logging once", async () => {
    const { db, episodes } = createFakeDb([
      notificationAction({ id: 1, automationId: 5, resolveDelaySeconds: 0 }),
    ]);
    const errorSpy = sinon.spy(logger, "error");
    try {
      using tracker = await createTrackerAsync(db);
      episodes.openAsync.rejects(new Error("duplicate key value"));
      episodes.getOpenAsync.resolves([]);

      await publishAsync(evaluation(at(0), { 5: true }));
      await publishAsync(evaluation(at(1), { 5: true }));
      assert.isTrue(episodes.openAsync.calledTwice);
      assert.isTrue(errorSpy.calledOnce);

      episodes.getOpenAsync.resolves([
        {
          id: 9,
          notificationActionId: 1,
          triggeredAt: at(-60),
          triggerConditions: automation(5, at(-60), true).conditions,
          notifiedAt: at(-60),
          lastNotifiedAt: at(-60),
          resolvedAt: null,
          resolveConditions: null,
          endReason: null,
          unknownSince: null,
        },
      ]);
      await publishAsync(evaluation(at(2), { 5: true }));
      assert.equal(tracker.openEpisodeFor(1)!.id, 9);

      await publishAsync(evaluation(at(3), { 5: true }));
      assert.equal(episodes.openAsync.callCount, 3);
      await publishAsync(evaluation(at(4), { 5: false }));
      assert.isTrue(episodes.closeAsync.calledOnceWith(9, at(4)));
      assert.isTrue(errorSpy.calledOnce);
    } finally {
      errorSpy.restore();
    }
  });

  it("treats a failure to queue a message like a failure to persist, and keeps going", async () => {
    const { db } = createFakeDb([
      notificationAction({ id: 1, automationId: 5 }),
      notificationAction({ id: 2, automationId: 5 }),
    ]);
    sink.failNext = true;
    using tracker = await createTrackerAsync(db);

    await publishAsync(evaluation(at(0), { 5: true }));
    assert.deepEqual(sink.kinds, ["2:triggered"]);
    assert.isNull(tracker.openEpisodeFor(1));
    assert.isNotNull(tracker.openEpisodeFor(2));

    await publishAsync(evaluation(at(1), { 5: true }));
    assert.deepEqual(sink.kinds, ["2:triggered", "1:triggered"]);
  });

  it("queues messages inside the transaction that records the episode", async () => {
    const { db } = createFakeDb([notificationAction({ id: 1, automationId: 5 })]);
    let insideTransaction = false;
    (db.runInTransactionAsync as sinon.SinonStub).callsFake(
      async (work: (transaction: ISprootTransaction) => Promise<unknown>) => {
        insideTransaction = true;
        try {
          return await work({
            notificationEpisodes: db.notificationEpisodes,
            notificationActions: db.automations.actions.notification,
          } as unknown as ISprootTransaction);
        } finally {
          insideTransaction = false;
        }
      },
    );
    const seen: boolean[] = [];
    sink.enqueueAsync = async () => {
      seen.push(insideTransaction);
    };
    using _tracker = await createTrackerAsync(db);

    await publishAsync(evaluation(at(0), { 5: true }));

    assert.deepEqual(seen, [true]);
  });

  it("starts tracking added actions, applies updated ones and forgets deleted ones", async () => {
    const { db, episodes } = createFakeDb([]);
    using tracker = await createTrackerAsync(db);

    await publishAsync(
      new NotificationActionAddedEvent({
        action: notificationAction({ id: 3, automationId: 5, triggerDelaySeconds: 60 }),
      }),
    );
    await publishAsync(evaluation(at(0), { 5: true }));
    assert.isTrue(episodes.openAsync.notCalled);

    await publishAsync(
      new NotificationActionUpdatedEvent({
        action: notificationAction({ id: 3, automationId: 5, triggerDelaySeconds: 0 }),
      }),
    );
    await publishAsync(evaluation(at(1), { 5: true }));
    assert.isTrue(episodes.openAsync.calledOnce);
    assert.deepEqual(episodes.openAsync.firstCall.args[1], at(0));

    await publishAsync(new NotificationActionDeletedEvent({ actionId: 3, automationId: 5 }));
    assert.isNull(tracker.openEpisodeFor(3));
    await publishAsync(evaluation(at(2), { 5: false }));
    assert.isTrue(episodes.closeAsync.notCalled);
  });

  it("waits out the startup grace period before reporting unavailable data", async () => {
    const { db, notification } = createFakeDb([notificationAction({ id: 1, automationId: 5 })]);
    using _tracker = await createTrackerAsync(db);

    await publishAsync(evaluation(new Date(STARTED_AT + 1000), { 5: "missing" }));
    assert.deepEqual(sink.kinds, []);

    await publishAsync(evaluation(at(0), { 5: "missing" }));
    assert.deepEqual(sink.kinds, ["1:data_unavailable"]);
    assert.isTrue(notification.setDataUnavailableNotifiedAtAsync.calledOnceWith(1, at(0)));
  });

  it("uses the staleness setting, and follows changes to it", async () => {
    const { db } = createFakeDb([notificationAction({ id: 1, automationId: 5 })]);
    using _tracker = await createTrackerAsync(db);
    const readingTime = at(0);
    const staleTriggered = (occurredAt: Date) => {
      const payload = automation(5, readingTime, true);
      return new AutomationsEvaluatedEvent(
        { triggered: new Map([[5, payload]]), evaluated: new Map([[5, payload]]) },
        occurredAt,
      );
    };

    await publishAsync(staleTriggered(at(601)));
    assert.deepEqual(sink.kinds, ["1:data_unavailable"]);

    await publishAsync(
      createEvent(Events.NOTIFICATIONS_STALE_AFTER_UPDATED, {
        key: "notifications.stale_after",
        value: null,
      }),
    );
    await publishAsync(staleTriggered(at(602)));
    assert.deepEqual(sink.kinds, ["1:data_unavailable", "1:data_restored", "1:triggered"]);
  });
});
