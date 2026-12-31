import { ConditionOperator } from "@sproot/common/automation/ConditionTypes";
import { assert } from "chai";
import {
  IConditionEvaluation,
  IConditionEvaluations,
} from "@sproot/common/automation/IAutomationEventPayload";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import {
  findMissingReferences,
  formatDuration,
  formatTime,
  hasPlaceholders,
  renderTemplate,
  TemplateContext,
} from "../TemplateRenderer";

const TRIGGERED_AT = new Date("2026-12-20T07:32:00Z");
const NOW = new Date("2026-12-20T15:53:00Z");

const sensorEvaluation = (observedValue: number | null): IConditionEvaluation => ({
  condition: {
    kind: "sensor",
    id: 37,
    sensorId: 12,
    readingType: ReadingType.temperature,
    operator: "less",
    comparisonValue: 2,
    comparisonLookback: null,
  },
  result: observedValue != null && observedValue < 2,
  observedValue,
  observedAt: observedValue == null ? null : NOW.toISOString(),
});

const outputEvaluation: IConditionEvaluation = {
  condition: {
    kind: "output",
    id: 5,
    outputId: 4,
    operator: "greaterOrEqual",
    comparisonValue: 50,
    comparisonLookback: null,
  },
  result: true,
  observedValue: 75,
  observedAt: NOW.toISOString(),
};

const weekdayEvaluation: IConditionEvaluation = {
  condition: { kind: "weekday", id: 2, weekdays: 127 },
  result: true,
  observedValue: null,
  observedAt: null,
};

function conditions(...allOf: IConditionEvaluation[]): IConditionEvaluations {
  return { allOf, anyOf: [], oneOf: [] };
}

function context(fields: Partial<TemplateContext> = {}): TemplateContext {
  return {
    kind: "triggered",
    automationName: "Frost",
    conditions: conditions(sensorEvaluation(1.25), outputEvaluation, weekdayEvaluation),
    occurredAt: NOW,
    episode: {
      triggeredAt: TRIGGERED_AT,
      triggerConditions: conditions(sensorEvaluation(-0.5)),
      resolvedAt: null,
      resolveConditions: null,
    },
    lookup: {
      sensor: (id) =>
        id === 12
          ? { name: "Bench", readings: { temperature: "1.250", humidity: "80.5" } }
          : undefined,
      output: (id) =>
        id === 4
          ? { name: "Heater", isPwm: true, value: 75, watts: null }
          : id === 6
            ? { name: "Fan", isPwm: false, value: 100, watts: 3.25 }
            : undefined,
    },
    temperatureUnit: "celsius",
    timeZone: "America/Los_Angeles",
    ...fields,
  };
}

describe("TemplateRenderer.ts", function () {
  it("fills in the automation, state and times", function () {
    assert.equal(
      renderTemplate(
        "{{automation.name}} {{state}} at {{trigger.time}} ({{now}}), {{duration}}",
        context(),
      ),
      "Frost triggered at Dec 19, 11:32 PM PST (Dec 20, 7:53 AM PST), 8h21m",
    );
    const resolved = context({
      kind: "resolved",
      episode: { ...context().episode!, resolvedAt: new Date("2026-12-20T09:32:00Z") },
    });
    assert.equal(
      renderTemplate("{{state}} {{resolve.time}} after {{duration}}", resolved),
      "resolved Dec 20, 1:32 AM PST after 2h0m",
    );
  });

  it("leaves episode times empty when there is no episode", function () {
    assert.equal(
      renderTemplate(
        "[{{trigger.time}}][{{resolve.time}}][{{duration}}][{{trigger.conditions}}][{{resolve.conditions}}][{{trigger.condition:sensor:37.value}}]",
        context({ episode: null }),
      ),
      "[][][][][][]",
    );
  });

  it("renders an output's power, or that it has no reading", function () {
    assert.equal(
      renderTemplate("{{output:6.watts}} {{output:4.watts}} {{output:9.watts}}", context()),
      "3.25 W no reading [missing output 9]",
    );
  });

  describe("conditions on an output's power", function () {
    const powerContext = (observedValue: number | null) =>
      context({
        conditions: conditions({
          condition: {
            kind: "output",
            id: 9,
            outputId: 6,
            metric: "watts",
            operator: "less",
            comparisonValue: 5,
            comparisonLookback: 2,
          },
          result: observedValue != null,
          observedValue,
          observedAt: observedValue == null ? null : NOW.toISOString(),
        }),
      });

    it("render in watts", function () {
      assert.equal(
        renderTemplate(
          "{{conditions}}, {{condition:output:9.value}}, {{condition:output:9.threshold}}",
          powerContext(0),
        ),
        "Fan power is 0 W (below 5 W), 0 W, 5 W",
      );
    });

    it("say when there is no reading", function () {
      assert.equal(
        renderTemplate("{{conditions}}, {{condition:output:9.value}}", powerContext(null)),
        "Fan power has no reading (below 5 W), no reading",
      );
    });
  });

  it("finds a missing output behind a power placeholder", function () {
    assert.deepEqual(
      findMissingReferences(["{{output:6.watts}} {{output:9.watts}}"], {
        lookup: context().lookup,
        conditions: new Set(),
      }),
      ["{{output:9.watts}}"],
    );
  });

  it("renders current sensor readings and output values with units", function () {
    assert.equal(
      renderTemplate(
        "{{sensor:12.temperature}} {{sensor:12.humidity}} {{sensor:12.pressure}} {{output:4}} {{output:6}}",
        context(),
      ),
      "1.25°C 80.5%rH no reading 75% on",
    );
    assert.equal(
      renderTemplate("{{sensor:12.temperature}}", context({ temperatureUnit: "fahrenheit" })),
      "34.25°F",
    );
  });

  it("renders one condition's value, threshold and summary", function () {
    assert.equal(
      renderTemplate(
        "{{condition:sensor:37.value}} / {{condition:sensor:37.threshold}} / {{condition:sensor:37.summary}}",
        context(),
      ),
      "1.25°C / 2°C / Bench temperature is 1.25°C (below 2°C)",
    );
    assert.equal(
      renderTemplate("{{condition:output:5.summary}}; {{condition:weekday:2.value}}", context()),
      "Heater is 75% (at least 50%); met",
    );
    assert.equal(
      renderTemplate(
        "{{condition:sensor:37.value}} / {{condition:sensor:37.summary}}",
        context({ conditions: conditions(sensorEvaluation(null)) }),
      ),
      "no reading / Bench temperature has no reading (below 2°C)",
    );
  });

  it("summarizes the sensor and output conditions, one per line", function () {
    assert.equal(
      renderTemplate("{{conditions}}", context()),
      "Bench temperature is 1.25°C (below 2°C)\nHeater is 75% (at least 50%)",
    );
  });

  it("reads trigger placeholders from the episode's snapshot", function () {
    assert.equal(
      renderTemplate("{{trigger.condition:sensor:37.value}}; {{trigger.conditions}}", context()),
      "-0.5°C; Bench temperature is -0.5°C (below 2°C)",
    );
  });

  it("reads resolve placeholders from the episode's resolve snapshot, empty until it resolves", function () {
    const template =
      "[{{resolve.condition:sensor:37.value}}][{{resolve.condition:sensor:37.summary}}][{{resolve.conditions}}]";
    assert.equal(renderTemplate(template, context()), "[][][]");
    assert.equal(
      renderTemplate(
        template,
        context({
          kind: "resolved",
          episode: {
            ...context().episode!,
            resolvedAt: new Date("2026-12-20T09:32:00Z"),
            resolveConditions: conditions(sensorEvaluation(2.5)),
          },
        }),
      ),
      "[2.5°C][Bench temperature is 2.5°C (below 2°C)][Bench temperature is 2.5°C (below 2°C)]",
    );
    assert.equal(
      renderTemplate(
        "{{resolve.condition:sensor:99.value}}",
        context({
          episode: { ...context().episode!, resolveConditions: conditions(sensorEvaluation(2.5)) },
        }),
      ),
      "[missing condition sensor:99]",
    );
  });

  it("marks references to things that do not exist", function () {
    assert.equal(
      renderTemplate(
        "{{sensor:99.temperature}} {{output:99}} {{condition:sensor:99.value}}",
        context(),
      ),
      "[missing sensor 99] [missing output 99] [missing condition sensor:99]",
    );
    const orphan = conditions({
      ...sensorEvaluation(1),
      condition: {
        ...sensorEvaluation(1).condition,
        sensorId: 98,
      } as IConditionEvaluation["condition"],
    });
    assert.equal(
      renderTemplate("{{conditions}}", context({ conditions: orphan })),
      "[missing sensor 98] temperature is 1°C (below 2°C)",
    );
  });

  it("leaves unknown placeholders and stray braces as written, and tolerates spaces", function () {
    assert.equal(
      renderTemplate("{{ automation.name }} {{nope}} {{sensor:12.colour}} {{ {x} }} }}", context()),
      "Frost {{nope}} {{sensor:12.colour}} {{ {x} }} }}",
    );
  });

  it("treats names inherited by every object as unknown reading types", function () {
    assert.equal(
      renderTemplate("{{sensor:12.toString}} {{sensor:12.constructor}}", context()),
      "{{sensor:12.toString}} {{sensor:12.constructor}}",
    );
  });

  it("describes a condition on an on/off output by the state it asks for", function () {
    const fan = (operator: ConditionOperator, comparisonValue: number): IConditionEvaluation => ({
      condition: {
        kind: "output",
        id: 8,
        outputId: 6,
        operator,
        comparisonValue,
        comparisonLookback: null,
      },
      result: true,
      observedValue: 100,
      observedAt: NOW.toISOString(),
    });
    const render = (template: string, evaluation: IConditionEvaluation) =>
      renderTemplate(template, context({ conditions: conditions(evaluation) }));

    assert.equal(render("{{conditions}}", fan("equal", 100)), "Fan is on (met when on)");
    assert.equal(render("{{conditions}}", fan("lessOrEqual", 0)), "Fan is on (met when off)");
    assert.equal(render("{{conditions}}", fan("greaterOrEqual", 0)), "Fan is on (always met)");
    assert.equal(render("{{conditions}}", fan("greater", 100)), "Fan is on (never met)");
    assert.equal(render("{{condition:output:8.threshold}}", fan("notEqual", 0)), "on");
    assert.equal(render("{{condition:output:8.value}}", fan("notEqual", 0)), "on");
  });

  it("detects placeholders", function () {
    assert.isTrue(hasPlaceholders("It is {{sensor:1.temperature}}"));
    assert.isFalse(hasPlaceholders("It is cold { really }"));
  });

  it("formats durations by their two largest units", function () {
    assert.deepEqual(
      [0, 45_000, 720_000, 30_060_000, 2 * 86_400_000 + 3 * 3_600_000, -5].map(formatDuration),
      ["0s", "45s", "12m", "8h21m", "2d3h", "0s"],
    );
  });

  it("formats times in the zone given", function () {
    assert.equal(formatTime(NOW, "UTC"), "Dec 20, 3:53 PM UTC");
  });

  describe("findMissingReferences", function () {
    const existing = {
      lookup: context().lookup,
      conditions: new Set(["sensor:3", "output:5", "weekday:7"]),
    };

    it("lists references to sensors, outputs and conditions that do not exist, once each", function () {
      assert.deepEqual(
        findMissingReferences(
          [
            "{{sensor:12.temperature}} {{sensor:99.temperature}} {{ sensor:99.temperature }}",
            "{{output:4}} {{output:98}} {{condition:sensor:3.value}} {{condition:time:8.summary}}",
            "{{trigger.condition:weekday:7.summary}} {{trigger.condition:output:6.value}} {{sensor:99.temperature}}",
            "{{resolve.condition:output:5.value}} {{resolve.condition:month:9.summary}}",
          ],
          existing,
        ),
        [
          "{{sensor:99.temperature}}",
          "{{ sensor:99.temperature }}",
          "{{output:98}}",
          "{{condition:time:8.summary}}",
          "{{trigger.condition:output:6.value}}",
          "{{resolve.condition:month:9.summary}}",
        ],
      );
    });

    it("ignores general placeholders, unknown reading types and anything unrecognized", function () {
      assert.deepEqual(
        findMissingReferences(
          [
            "{{automation.name}} {{state}} {{conditions}} {{trigger.conditions}} {{duration}}",
            "{{sensor:99.colour}} {{trigger.sensor:99.temperature}} {{resolve.output:99}} {{weather}}",
            "{{sensor:99.toString}} {{sensor:99.hasOwnProperty}}",
            "{{output:x}} {{resolve.time}} {{resolve.conditions}} {{condition:sensor:3.observed}}",
            "",
          ],
          existing,
        ),
        [],
      );
    });
  });
});
