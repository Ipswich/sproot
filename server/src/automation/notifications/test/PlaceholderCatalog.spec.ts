import { assert } from "chai";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { buildPlaceholderCatalog } from "../PlaceholderCatalog";
import { renderTemplate } from "../TemplateRenderer";

describe("PlaceholderCatalog.ts", function () {
  const catalog = buildPlaceholderCatalog({
    sensors: [
      { id: 12, name: "Bench", readingTypes: [ReadingType.temperature, ReadingType.humidity] },
    ],
    outputs: [{ id: 4, name: "Heater", isPwm: true, hasMeter: false }],
    sensorConditions: [
      {
        id: 37,
        automationId: 1,
        groupType: "allOf",
        operator: "less",
        comparisonValue: 2,
        comparisonLookback: null,
        sensorId: 12,
        sensorName: "Bench",
        readingType: ReadingType.temperature,
      },
    ],
    outputConditions: [
      {
        id: 5,
        automationId: 1,
        groupType: "anyOf",
        operator: "greaterOrEqual",
        comparisonValue: 50,
        comparisonLookback: null,
        outputId: 4,
        metric: "value",
        outputName: "Heater",
      },
    ],
    temperatureUnit: "fahrenheit",
  });

  const meteredCatalog = buildPlaceholderCatalog({
    sensors: [],
    outputs: [{ id: 6, name: "Pump", isPwm: false, hasMeter: true }],
    sensorConditions: [],
    outputConditions: [],
    temperatureUnit: "celsius",
  });

  it("lists the general placeholders first", function () {
    assert.deepEqual(
      catalog.slice(0, 9).map((entry) => entry.placeholder),
      [
        "{{automation.name}}",
        "{{state}}",
        "{{now}}",
        "{{conditions}}",
        "{{trigger.time}}",
        "{{resolve.time}}",
        "{{duration}}",
        "{{trigger.conditions}}",
        "{{resolve.conditions}}",
      ],
    );
  });

  it("lists each condition's fields with a readable label, in the temperature unit set", function () {
    const conditionEntries = catalog.filter((entry) => entry.placeholder.includes("condition:"));
    assert.deepEqual(
      conditionEntries.map(({ placeholder, label, group }) => ({ placeholder, label, group })),
      [
        {
          placeholder: "{{condition:sensor:37.summary}}",
          label: "Bench temperature below 35.6°F: summary",
          group: "conditions",
        },
        {
          placeholder: "{{condition:sensor:37.value}}",
          label: "Bench temperature below 35.6°F: value",
          group: "conditions",
        },
        {
          placeholder: "{{condition:sensor:37.threshold}}",
          label: "Bench temperature below 35.6°F: threshold",
          group: "conditions",
        },
        {
          placeholder: "{{trigger.condition:sensor:37.value}}",
          label: "Bench temperature below 35.6°F: value when triggered",
          group: "trigger",
        },
        {
          placeholder: "{{resolve.condition:sensor:37.value}}",
          label: "Bench temperature below 35.6°F: value when resolved",
          group: "resolve",
        },
        {
          placeholder: "{{condition:output:5.summary}}",
          label: "Heater at least 50%: summary",
          group: "conditions",
        },
        {
          placeholder: "{{condition:output:5.value}}",
          label: "Heater at least 50%: value",
          group: "conditions",
        },
        {
          placeholder: "{{condition:output:5.threshold}}",
          label: "Heater at least 50%: threshold",
          group: "conditions",
        },
        {
          placeholder: "{{trigger.condition:output:5.value}}",
          label: "Heater at least 50%: value when triggered",
          group: "trigger",
        },
        {
          placeholder: "{{resolve.condition:output:5.value}}",
          label: "Heater at least 50%: value when resolved",
          group: "resolve",
        },
      ],
    );
  });

  it("labels a condition on an on/off output by the state it asks for", function () {
    const outputCondition = {
      id: 8,
      automationId: 1,
      groupType: "allOf" as const,
      comparisonLookback: null,
      outputId: 6,
      metric: "value" as const,
      outputName: "Fan",
    };
    const labels = buildPlaceholderCatalog({
      sensors: [],
      outputs: [{ id: 6, name: "Fan", isPwm: false, hasMeter: true }],
      sensorConditions: [],
      outputConditions: [
        { ...outputCondition, id: 8, operator: "equal", comparisonValue: 100 },
        { ...outputCondition, id: 9, operator: "less", comparisonValue: 50 },
        { ...outputCondition, id: 10, operator: "greaterOrEqual", comparisonValue: 0 },
        { ...outputCondition, id: 11, metric: "watts", operator: "less", comparisonValue: 5 },
      ],
      temperatureUnit: "celsius",
    })
      .filter((entry) => entry.placeholder.endsWith(".summary}}"))
      .map((entry) => entry.label);

    assert.deepEqual(labels, [
      "Fan on: summary",
      "Fan off: summary",
      "Fan always met: summary",
      "Fan power below 5 W: summary",
    ]);
  });

  it("lists every sensor reading and output", function () {
    assert.deepEqual(
      catalog
        .filter((entry) => entry.group === "sensors" || entry.group === "outputs")
        .map(({ placeholder, label }) => [placeholder, label]),
      [
        ["{{sensor:12.temperature}}", "Bench temperature"],
        ["{{sensor:12.humidity}}", "Bench humidity"],
        ["{{output:4}}", "Heater"],
      ],
    );
  });

  it("lists the power of outputs with a meter", function () {
    const outputs = meteredCatalog.filter((entry) => entry.group === "outputs");
    assert.deepEqual(outputs, [
      {
        placeholder: "{{output:6}}",
        label: "Pump",
        group: "outputs",
        description: "The current value: a percentage, or on and off.",
      },
      {
        placeholder: "{{output:6.watts}}",
        label: "Pump power",
        group: "outputs",
        description: "The latest power reading, with units.",
      },
    ]);
  });

  it("lists only placeholders the renderer understands", function () {
    for (const { placeholder } of [...catalog, ...meteredCatalog]) {
      const rendered = renderTemplate(placeholder, {
        kind: "triggered",
        automationName: "Frost",
        conditions: { allOf: [], anyOf: [], oneOf: [] },
        occurredAt: new Date(),
        episode: null,
        lookup: { sensor: () => undefined, output: () => undefined },
        temperatureUnit: "celsius",
      });
      assert.notEqual(rendered, placeholder, placeholder);
    }
  });
});
