import { assert } from "chai";
import { SDBNotificationDelivery } from "@sproot/common/database/SDBNotificationDelivery";
import { toNotificationDeliveryResponse } from "../toNotificationDeliveryResponse";

describe("toNotificationDeliveryResponse", () => {
  const delivery: SDBNotificationDelivery = {
    id: 40,
    notificationDestinationId: 1,
    notificationActionId: null,
    notificationEpisodeId: null,
    kind: "rate_limited",
    title: "Limit reached",
    body: "Too many messages.",
    severity: "warning",
    status: "pending",
    attempts: 0,
    nextAttemptAt: new Date("2026-12-19T23:32:00Z"),
    lastError: null,
    createdAt: new Date("2026-12-19T23:31:00Z"),
    sentAt: null,
  };

  it("sends every property, with ISO times and null for what is not set", () => {
    assert.deepEqual<object>(toNotificationDeliveryResponse(delivery), {
      ...delivery,
      nextAttemptAt: "2026-12-19T23:32:00.000Z",
      createdAt: "2026-12-19T23:31:00.000Z",
    });
  });

  it("leaves out properties that are not part of the API", () => {
    const row = { ...delivery, appriseUrl: "pover://user@token" };
    assert.notProperty(toNotificationDeliveryResponse(row), "appriseUrl");
  });
});
