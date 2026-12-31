import { IAutomationEventPayload } from "@sproot/common/automation/IAutomationEventPayload";
import { NotificationActionManager } from "../NotificationActionManager";
import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { MemoryEventBus } from "../../../eventbus/MemoryEventBus";
import { AutomationsEvaluatedEvent } from "../../../eventbus/events/automations/AutomationsEvaluatedEvent";
import {
  NotificationActionAddedEvent,
  NotificationActionDeletedEvent,
  NotificationActionUpdatedEvent,
} from "../../../eventbus/events/actions/NotificationActionEvents";
import type { INotificationActionsRepository } from "../../../database/repositories/automations/actions/INotificationActionsRepository";
import type { OpenEpisodeState } from "../NotificationStateMachine";
import type { NotificationMessage } from "../NotificationSink";
import type { RenderedNotification } from "../NotificationMessageRenderer";
import { notificationAction } from "../../../test/stubs";

const createStubNotificationActionsRepository =
  (): sinon.SinonStubbedInstance<INotificationActionsRepository> =>
    ({
      getAllAsync: sinon.stub(),
      getAsync: sinon.stub(),
      addAsync: sinon.stub(),
      getNotificationActionByIdAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
    }) as unknown as sinon.SinonStubbedInstance<INotificationActionsRepository>;

function evaluation(automationId: number, automationName = `Automation ${automationId}`) {
  return {
    automationId,
    automationName,
    operator: "or",
    conditions: { allOf: [], anyOf: [], oneOf: [] },
  } satisfies IAutomationEventPayload;
}

function openEpisode(fields: Partial<OpenEpisodeState> = {}): OpenEpisodeState {
  return {
    id: 12,
    triggeredAt: new Date("2026-12-19T20:00:00.000Z"),
    triggerConditions: { allOf: [], anyOf: [], oneOf: [] },
    notifiedAt: new Date("2026-12-19T20:00:00.000Z"),
    lastNotifiedAt: new Date("2026-12-19T20:00:00.000Z"),
    unknownSince: null,
    ...fields,
  };
}

describe("NotificationActionManager.ts tests", () => {
  let logger: winston.Logger;
  let errorStub: sinon.SinonStub;
  let notificationActions: sinon.SinonStubbedInstance<INotificationActionsRepository>;
  let eventBus: MemoryEventBus;
  let episodes: Map<number, OpenEpisodeState>;

  beforeEach(() => {
    errorStub = sinon.stub();
    logger = {
      info: sinon.stub(),
      error: errorStub,
      debug: sinon.stub(),
      warn: sinon.stub(),
      verbose: sinon.stub(),
    } as unknown as winston.Logger;
    notificationActions = createStubNotificationActionsRepository();
    notificationActions.getAllAsync.resolves([]);
    eventBus = new MemoryEventBus(logger);
    episodes = new Map();
  });

  afterEach(() => {
    sinon.restore();
  });

  const createManagerAsync = (
    renderer: {
      renderAsync(message: NotificationMessage): Promise<RenderedNotification>;
    } | null = null,
  ) =>
    NotificationActionManager.createInstanceAsync(
      notificationActions,
      eventBus,
      logger,
      (actionId) => episodes.get(actionId) ?? null,
      renderer,
    );

  const publishEvaluationAsync = async (
    evaluated: IAutomationEventPayload[],
    triggeredIds: number[],
    occurredAt = new Date(),
  ) => {
    const byId = new Map(evaluated.map((payload) => [payload.automationId, payload]));
    await eventBus.publishAsync(
      new AutomationsEvaluatedEvent(
        {
          evaluated: byId,
          triggered: new Map(triggeredIds.map((id) => [id, byId.get(id)!])),
        },
        occurredAt,
      ),
    );
  };

  describe("getActiveNotificationsAsync", () => {
    it("lists an action with an open episode, with the automation's latest evaluation", async () => {
      notificationActions.getAllAsync.resolves([
        notificationAction({ id: 1, automationId: 1, subject: "Frost", content: "Too cold" }),
      ]);
      episodes.set(1, openEpisode());
      using manager = await createManagerAsync();

      await publishEvaluationAsync([evaluation(1)], [1]);

      assert.deepEqual((await manager.getActiveNotificationsAsync()).notifications, [
        {
          notificationId: 1,
          subject: "Frost",
          content: "Too cold",
          payload: evaluation(1),
          conditionsMet: true,
          episode: { id: 12, triggeredAt: "2026-12-19T20:00:00.000Z", unknownSince: null },
        },
      ]);
    });

    it("leaves out a triggered action whose trigger delay has not passed", async () => {
      notificationActions.getAllAsync.resolves([notificationAction({ id: 1, automationId: 1 })]);
      using manager = await createManagerAsync();

      await publishEvaluationAsync([evaluation(1)], [1]);

      assert.lengthOf((await manager.getActiveNotificationsAsync()).notifications, 0);
    });

    it("keeps an action whose conditions cleared until its episode resolves", async () => {
      notificationActions.getAllAsync.resolves([notificationAction({ id: 1, automationId: 1 })]);
      episodes.set(1, openEpisode());
      using manager = await createManagerAsync();

      await publishEvaluationAsync([evaluation(1)], []);

      const [notification] = (await manager.getActiveNotificationsAsync()).notifications;
      assert.equal(notification?.notificationId, 1);
      assert.isFalse(notification?.conditionsMet);
    });

    it("reports conditions as unknown while the episode's data is unavailable", async () => {
      notificationActions.getAllAsync.resolves([notificationAction({ id: 1, automationId: 1 })]);
      episodes.set(1, openEpisode({ unknownSince: new Date("2026-12-19T20:05:00.000Z") }));
      using manager = await createManagerAsync();

      await publishEvaluationAsync([evaluation(1)], []);

      const [notification] = (await manager.getActiveNotificationsAsync()).notifications;
      assert.isNull(notification?.conditionsMet);
      assert.equal(notification?.episode.unknownSince, "2026-12-19T20:05:00.000Z");
    });

    it("leaves out an action whose automation was not evaluated", async () => {
      notificationActions.getAllAsync.resolves([notificationAction({ id: 1, automationId: 1 })]);
      episodes.set(1, openEpisode());
      using manager = await createManagerAsync();

      await publishEvaluationAsync([evaluation(2)], [2]);

      assert.lengthOf((await manager.getActiveNotificationsAsync()).notifications, 0);
    });

    it("lists each action with an open episode, by action id", async () => {
      notificationActions.getAllAsync.resolves([
        notificationAction({ id: 3, automationId: 1 }),
        notificationAction({ id: 1, automationId: 1 }),
        notificationAction({ id: 2, automationId: 2 }),
      ]);
      episodes.set(1, openEpisode({ id: 1 }));
      episodes.set(2, openEpisode({ id: 2 }));
      episodes.set(3, openEpisode({ id: 3 }));
      using manager = await createManagerAsync();

      await publishEvaluationAsync([evaluation(1), evaluation(2)], [1]);

      const notifications = (await manager.getActiveNotificationsAsync()).notifications;
      assert.deepEqual(
        notifications.map((notification) => [
          notification.notificationId,
          notification.conditionsMet,
        ]),
        [
          [3, true],
          [1, true],
          [2, false],
        ],
      );
    });

    it("reports when the automations last ran", async () => {
      using manager = await createManagerAsync();
      assert.deepEqual(await manager.getActiveNotificationsAsync(), {
        lastRunAt: 0,
        notifications: [],
      });

      const occurredAt = new Date("2026-12-19T20:10:00.000Z");
      await publishEvaluationAsync([], [], occurredAt);

      assert.equal((await manager.getActiveNotificationsAsync()).lastRunAt, occurredAt.getTime());
    });

    it("renders the subject and message as a trigger of the open episode", async () => {
      const action = notificationAction({ id: 1, automationId: 1, subject: "{{automation.name}}" });
      notificationActions.getAllAsync.resolves([action]);
      const episode = openEpisode();
      episodes.set(1, episode);
      const renderAsync = sinon
        .stub<[NotificationMessage], Promise<RenderedNotification>>()
        .resolves({ title: "Greenhouse", body: "Held for 5m", severity: "warning" });
      using manager = await createManagerAsync({ renderAsync });
      await publishEvaluationAsync([evaluation(1, "Greenhouse")], [1]);

      const now = new Date("2026-12-19T20:05:00.000Z");
      const [notification] = (await manager.getActiveNotificationsAsync(now)).notifications;

      assert.equal(notification?.subject, "Greenhouse");
      assert.equal(notification?.content, "Held for 5m");
      assert.deepEqual(renderAsync.firstCall.args[0], {
        kind: "triggered",
        action,
        episodeId: 12,
        episode: {
          triggeredAt: episode.triggeredAt,
          triggerConditions: episode.triggerConditions,
          resolvedAt: null,
          resolveConditions: null,
        },
        automation: evaluation(1, "Greenhouse"),
        occurredAt: now,
      });
    });

    it("shows the unrendered templates and logs an error when rendering fails", async () => {
      notificationActions.getAllAsync.resolves([
        notificationAction({ id: 1, automationId: 1, subject: "{{state}}", content: "Body" }),
      ]);
      episodes.set(1, openEpisode());
      using manager = await createManagerAsync({
        renderAsync: sinon.stub().rejects(new Error("no settings")),
      });
      await publishEvaluationAsync([evaluation(1)], [1]);

      const [notification] = (await manager.getActiveNotificationsAsync()).notifications;

      assert.equal(notification?.subject, "{{state}}");
      assert.equal(notification?.content, "Body");
      assert.isTrue(errorStub.calledOnce);
    });
  });

  describe("action events", () => {
    it("loads the actions from the database on creation", async () => {
      notificationActions.getAllAsync.resolves([notificationAction({ id: 1, automationId: 1 })]);
      episodes.set(1, openEpisode());
      using manager = await createManagerAsync();

      await publishEvaluationAsync([evaluation(1)], [1]);

      assert.isTrue(notificationActions.getAllAsync.calledOnce);
      assert.lengthOf((await manager.getActiveNotificationsAsync()).notifications, 1);
    });

    it("adds, updates and removes actions as they change", async () => {
      episodes.set(1, openEpisode());
      using manager = await createManagerAsync();
      await publishEvaluationAsync([evaluation(1)], [1]);

      await eventBus.publishAsync(
        new NotificationActionAddedEvent({
          action: notificationAction({ id: 1, automationId: 1, subject: "First" }),
        }),
      );
      assert.equal(
        (await manager.getActiveNotificationsAsync()).notifications[0]?.subject,
        "First",
      );

      await eventBus.publishAsync(
        new NotificationActionUpdatedEvent({
          action: notificationAction({ id: 1, automationId: 1, subject: "Edited" }),
        }),
      );
      const afterUpdate = (await manager.getActiveNotificationsAsync()).notifications;
      assert.lengthOf(afterUpdate, 1);
      assert.equal(afterUpdate[0]?.subject, "Edited");

      await eventBus.publishAsync(
        new NotificationActionDeletedEvent({ actionId: 1, automationId: 1 }),
      );
      assert.lengthOf((await manager.getActiveNotificationsAsync()).notifications, 0);
    });

    it("logs an error when the actions cannot be loaded", async () => {
      notificationActions.getAllAsync.rejects(new Error("DB Error"));

      using manager = await createManagerAsync();

      assert.isTrue(errorStub.calledOnce);
      assert.lengthOf((await manager.getActiveNotificationsAsync()).notifications, 0);
    });
  });

  it("stops listening for events when disposed", async () => {
    const manager = await createManagerAsync();

    manager[Symbol.dispose]();
    await publishEvaluationAsync([], []);

    assert.equal((await manager.getActiveNotificationsAsync()).lastRunAt, 0);
  });
});
