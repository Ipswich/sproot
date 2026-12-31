import { NotificationMessageRenderer } from "../automation/notifications/NotificationMessageRenderer";
import sinon, { SinonStub } from "sinon";
import { ISprootDB } from "../database/ISprootDB";
import type { IConditionsRepository } from "../database/repositories/automations/conditions/IConditionsRepository";
import { IAutomationEventPayload } from "@sproot/common/automation/IAutomationEventPayload";
import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import type { AutomationsEvaluatedPayload } from "../eventbus/events/automations/AutomationsEvaluatedEvent";

/** Maps every method of `T`, at any depth, to a `SinonStub` typed with that method's parameters and return type. */
export type DeepStubbed<T> = T & {
  [K in keyof T]: T[K] extends (...args: infer TArgs) => infer TReturn
    ? SinonStub<TArgs, TReturn>
    : DeepStubbed<T[K]>;
};

export type MockSprootDB = DeepStubbed<ISprootDB>;

/** Creates stubbed condition repositories whose lookups resolve to no conditions and no violations. */
export function createConditionsRepositoryStub(): DeepStubbed<IConditionsRepository> {
  const conditions: DeepStubbed<IConditionsRepository> = {
    sensor: {
      getAsync: sinon.stub(),
      addAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      getMostRecentViolationAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
    },
    output: {
      getAsync: sinon.stub(),
      addAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      getMostRecentViolationAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
    },
    time: {
      getAsync: sinon.stub(),
      addAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
    },
    weekday: {
      getAsync: sinon.stub(),
      addAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
    },
    month: {
      getAsync: sinon.stub(),
      addAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
    },
    dateRange: {
      getAsync: sinon.stub(),
      addAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
    },
  };
  conditions.sensor.getAsync.resolves([]);
  conditions.sensor.getMostRecentViolationAsync.resolves(null);
  conditions.output.getAsync.resolves([]);
  conditions.output.getMostRecentViolationAsync.resolves(null);
  conditions.time.getAsync.resolves([]);
  conditions.weekday.getAsync.resolves([]);
  conditions.month.getAsync.resolves([]);
  conditions.dateRange.getAsync.resolves([]);
  return conditions;
}

/** An `AutomationsEvaluatedEvent` payload in which every evaluated automation is triggered. */
export function triggeredPayload(
  triggered: Map<number, IAutomationEventPayload>,
): AutomationsEvaluatedPayload {
  return { triggered, evaluated: triggered };
}

/** A notification action with the database defaults, overridden by `fields`. */
export function notificationAction(
  fields: Pick<SDBNotificationAction, "id" | "automationId"> & Partial<SDBNotificationAction>,
): SDBNotificationAction {
  return {
    subject: "Subject",
    content: "Content",
    resolveContent: null,
    severity: "warning",
    notifyOnResolve: true,
    triggerDelaySeconds: 0,
    resolveDelaySeconds: 60,
    cooldownSeconds: 300,
    renotifySeconds: null,
    destinationIds: [],
    ...fields,
  };
}

/** A message renderer with no sensors or outputs, Celsius temperatures and UTC times. */
export function emptyMessageRenderer(): NotificationMessageRenderer {
  return new NotificationMessageRenderer(
    { sensor: () => undefined, output: () => undefined },
    async () => "celsius",
    "UTC",
  );
}
