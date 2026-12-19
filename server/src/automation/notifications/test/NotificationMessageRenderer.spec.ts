import { assert } from "chai";
import { notificationAction } from "../../../test/stubs";
import { renderNotification } from "../NotificationMessageRenderer";
import { NotificationMessage } from "../NotificationSink";

function message(kind: NotificationMessage["kind"]): NotificationMessage {
  return {
    kind,
    action: notificationAction({
      id: 1,
      automationId: 1,
      subject: "Cold weather",
      content: "It is cold.",
      severity: "failure",
    }),
    episodeId: 1,
    automation: {
      automationId: 1,
      automationName: "Cold",
      operator: "or",
      conditions: { allOf: [], anyOf: [], oneOf: [] },
    },
    occurredAt: new Date(),
  };
}

describe("NotificationMessageRenderer.ts", function () {
  it("titles each kind and gives resolves the success type", function () {
    const rendered = (
      ["triggered", "renotify", "resolved", "data_unavailable", "data_restored"] as const
    ).map((kind) => {
      const { title, body, severity, filterSeverity } = renderNotification(message(kind));
      return { title, body, severity, filterSeverity };
    });

    assert.deepEqual(rendered, [
      {
        title: "Cold weather",
        body: "It is cold.",
        severity: "failure",
        filterSeverity: "failure",
      },
      {
        title: "Still active: Cold weather",
        body: "It is cold.",
        severity: "failure",
        filterSeverity: "failure",
      },
      {
        title: "Resolved: Cold weather",
        body: "It is cold.",
        severity: "success",
        filterSeverity: "failure",
      },
      {
        title: "Data unavailable: Cold weather",
        body: "It is cold.",
        severity: "warning",
        filterSeverity: "warning",
      },
      {
        title: "Data restored: Cold weather",
        body: "It is cold.",
        severity: "success",
        filterSeverity: "warning",
      },
    ]);
  });
});
