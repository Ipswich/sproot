import { assert } from "chai";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { notificationAction } from "../../../test/stubs";
import { createTemplateLookup, NotificationMessageRenderer } from "../NotificationMessageRenderer";
import type { OutputList } from "../../../outputs/list/OutputList";
import type { SensorList } from "../../../sensors/list/SensorList";
import { NotificationMessage } from "../NotificationSink";
import { TemperatureUnit } from "../../../database/settings/SettingsSchema";

const NOW = new Date("2026-12-20T15:53:00Z");

function message(
  kind: NotificationMessage["kind"],
  actionFields: Parameters<typeof notificationAction>[0] = { id: 1, automationId: 1 },
): NotificationMessage {
  return {
    kind,
    action: notificationAction({
      subject: "Cold weather",
      content: "It is cold.",
      severity: "failure",
      ...actionFields,
    }),
    episodeId: 1,
    episode: {
      triggeredAt: new Date("2026-12-20T07:32:00Z"),
      triggerConditions: { allOf: [], anyOf: [], oneOf: [] },
      resolvedAt: kind === "resolved" ? NOW : null,
      resolveConditions: null,
    },
    automation: {
      automationId: 1,
      automationName: "Bench",
      operator: "or",
      conditions: {
        allOf: [
          {
            condition: {
              kind: "sensor",
              id: 3,
              sensorId: 12,
              readingType: ReadingType.temperature,
              operator: "less",
              comparisonValue: 2,
              comparisonLookback: null,
            },
            result: true,
            observedValue: 1.5,
            observedAt: NOW.toISOString(),
          },
        ],
        anyOf: [],
        oneOf: [],
      },
    },
    occurredAt: NOW,
  };
}

function renderer(unit: TemperatureUnit = "celsius") {
  return new NotificationMessageRenderer(
    {
      sensor: (id) => (id === 12 ? { name: "Bench", readings: { temperature: "1.5" } } : undefined),
      output: () => undefined,
    },
    async () => unit,
    "UTC",
  );
}

describe("NotificationMessageRenderer.ts", function () {
  it("titles each kind and picks the message type", async function () {
    const rendered = [];
    for (const kind of [
      "triggered",
      "renotify",
      "resolved",
      "data_unavailable",
      "data_restored",
    ] as const) {
      const { title, severity } = await renderer().renderAsync(message(kind));
      rendered.push({ title, severity });
    }

    assert.deepEqual(rendered, [
      { title: "Cold weather", severity: "failure" },
      { title: "Still active: Cold weather", severity: "failure" },
      { title: "Resolved: Cold weather", severity: "success" },
      { title: "Data unavailable: Cold weather", severity: "warning" },
      { title: "Data restored: Cold weather", severity: "success" },
    ]);
  });

  it("follows content without placeholders with the condition summaries", async function () {
    const { body } = await renderer().renderAsync(message("triggered"));

    assert.equal(body, "It is cold.\nBench temperature is 1.5°C (below 2°C)");
  });

  it("renders content with placeholders as written, in the temperature unit set", async function () {
    const { title, body } = await renderer("fahrenheit").renderAsync(
      message("renotify", {
        id: 1,
        automationId: 1,
        subject: "{{automation.name}} is cold",
        content: "Now {{sensor:12.temperature}}, for {{duration}}.",
      }),
    );

    assert.equal(title, "Still active: Bench is cold");
    assert.equal(body, "Now 34.7°F, for 8h21m.");
  });

  it("uses the default resolve message unless the action has its own", async function () {
    assert.equal(
      (await renderer().renderAsync(message("resolved"))).body,
      "Resolved at Dec 20, 3:53 PM UTC, after 8h21m.\nBench temperature is 1.5°C (below 2°C)",
    );
    assert.equal(
      (
        await renderer().renderAsync(
          message("resolved", {
            id: 1,
            automationId: 1,
            resolveContent: "Warm again: {{sensor:12.temperature}}",
          }),
        )
      ).body,
      "Warm again: 1.5°C",
    );
  });

  it("explains data unavailable and restored messages", async function () {
    assert.match(
      (await renderer().renderAsync(message("data_unavailable"))).body,
      /^Sproot has no current data for Bench, so it cannot tell whether this notification's conditions are met\.\n/,
    );
    assert.match(
      (await renderer().renderAsync(message("data_restored"))).body,
      /^Data for Bench is available again\.\n/,
    );
  });
});

describe("createTemplateLookup", function () {
  const FIVE_MINUTES = 5 * 60 * 1000;
  for (const { name, age, expected } of [
    { name: "gives an output's watts for 5 minutes", age: FIVE_MINUTES - 1000, expected: 3 },
    { name: "gives no watts from an older reading", age: FIVE_MINUTES + 1000, expected: null },
    { name: "gives no watts without a reading", age: null, expected: null },
  ]) {
    it(name, function () {
      const latestWatts =
        age === null ? null : { watts: 3, readAt: new Date(Date.now() - age), isSettled: true };
      const lookup = createTemplateLookup(
        { sensors: {} } as SensorList,
        {
          outputs: { 4: { name: "Pump", isPwm: false, value: 100, latestWatts } },
        } as unknown as OutputList,
      );

      assert.deepEqual(lookup.output(4), {
        name: "Pump",
        isPwm: false,
        value: 100,
        watts: expected,
      });
    });
  }
});
