import { assert } from "chai";
import { IActiveNotification } from "../../../../automation/notifications/IActiveNotification";
import { toActiveNotificationsResponse } from "../toActiveNotificationsResponse";

describe("toActiveNotificationsResponse", () => {
  const notification: IActiveNotification = {
    notificationId: 1,
    subject: "Frost",
    content: "It is cold.",
    payload: {
      automationId: 2,
      automationName: "Heater",
      operator: "and",
      conditions: {
        allOf: [
          {
            condition: { kind: "month", id: 5, months: 7 },
            result: true,
            observedValue: null,
            observedAt: null,
          },
        ],
        anyOf: [],
        oneOf: [],
      },
    },
    conditionsMet: null,
    episode: {
      id: 12,
      triggeredAt: "2026-12-19T23:32:00.000Z",
      unknownSince: "2026-12-19T23:40:00.000Z",
    },
  };

  it("sends every property of each notification", () => {
    const active = { lastRunAt: 1713523200000, notifications: [notification] };
    assert.deepEqual<object>(toActiveNotificationsResponse(active), active);
  });

  it("leaves out properties that are not part of the API", () => {
    const row = {
      ...notification,
      internal: true,
      payload: { ...notification.payload, internal: true },
      episode: { ...notification.episode, internal: true },
    };
    assert.deepEqual<object>(
      toActiveNotificationsResponse({ lastRunAt: 0, notifications: [row] }),
      {
        lastRunAt: 0,
        notifications: [notification],
      },
    );
  });
});
