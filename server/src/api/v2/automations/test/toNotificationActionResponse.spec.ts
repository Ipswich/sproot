import { assert } from "chai";
import { NotificationAction } from "../../../../automation/notifications/NotificationAction";
import { toNotificationActionResponse } from "../toNotificationActionResponse";

describe("toNotificationActionResponse", () => {
  const action: NotificationAction = {
    id: 1,
    automationId: 2,
    subject: "Frost",
    content: "It is cold.",
    resolveContent: "It is warm.",
    severity: "failure",
    notifyOnResolve: false,
    triggerDelaySeconds: 10,
    resolveDelaySeconds: 20,
    cooldownSeconds: 30,
    renotifySeconds: 3600,
    destinationIds: [3, 4],
  };

  it("sends every setting of the action", () => {
    assert.deepEqual<object>(toNotificationActionResponse(action), action);
  });

  it("sends null for a resolve message or reminder interval that is not set", () => {
    const unset = { ...action, resolveContent: null, renotifySeconds: null };
    assert.deepEqual<object>(toNotificationActionResponse(unset), unset);
  });

  it("leaves out properties that are not part of the API", () => {
    const row = { ...action, internal: true };
    assert.notProperty(toNotificationActionResponse(row), "internal");
  });
});
