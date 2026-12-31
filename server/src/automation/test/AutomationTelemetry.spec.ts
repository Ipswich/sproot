import { assert } from "chai";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { conditionAttributes } from "../AutomationTelemetry";

describe("AutomationTelemetry", () => {
  describe("conditionAttributes", () => {
    it("records a sensor condition's comparison and the value it compared", () => {
      assert.deepEqual(
        conditionAttributes(
          "allOf",
          {
            kind: "sensor",
            id: 3,
            sensorId: 5,
            readingType: ReadingType.humidity,
            operator: "lessOrEqual",
            comparisonValue: 60,
            comparisonLookback: 10,
          },
          false,
          72.5,
        ),
        {
          "sproot.condition.id": 3,
          "sproot.condition.kind": "sensor",
          "sproot.condition.group": "allOf",
          "sproot.condition.passed": false,
          "sproot.sensor.id": 5,
          "sproot.sensor.reading_type": "humidity",
          "sproot.condition.operator": "lessOrEqual",
          "sproot.condition.comparison_value": 60,
          "sproot.condition.lookback_minutes": 10,
          "sproot.condition.observed_value": 72.5,
        },
      );
    });

    it("leaves out the observed value and lookback of an output condition that has neither", () => {
      assert.deepEqual(
        conditionAttributes(
          "oneOf",
          {
            kind: "output",
            id: 8,
            outputId: 2,
            operator: "equal",
            comparisonValue: 100,
            comparisonLookback: null,
          },
          false,
          null,
        ),
        {
          "sproot.condition.id": 8,
          "sproot.condition.kind": "output",
          "sproot.condition.group": "oneOf",
          "sproot.condition.passed": false,
          "sproot.output.id": 2,
          "sproot.output.metric": "value",
          "sproot.condition.operator": "equal",
          "sproot.condition.comparison_value": 100,
        },
      );
    });

    it("records the window and repeat of a time condition, leaving out what is unset", () => {
      assert.deepInclude(
        conditionAttributes(
          "anyOf",
          {
            kind: "time",
            id: 1,
            startTime: "08:00",
            endTime: "sunset",
            repeatInterval: null,
            repeatDuration: undefined,
          },
          true,
          null,
        ),
        { "sproot.condition.start_time": "08:00", "sproot.condition.end_time": "sunset" },
      );
      const attributes = conditionAttributes("anyOf", { kind: "time", id: 1 }, true, null);
      assert.notProperty(attributes, "sproot.condition.start_time");
      assert.notProperty(attributes, "sproot.condition.repeat_interval_minutes");
    });

    it("names the weekdays and months a condition is active on", () => {
      assert.deepInclude(
        conditionAttributes("allOf", { kind: "weekday", id: 1, weekdays: 0b1000001 }, true, null),
        { "sproot.condition.weekdays": ["sun", "sat"] },
      );
      assert.deepInclude(
        conditionAttributes("allOf", { kind: "month", id: 1, months: 0b100000000011 }, true, null),
        { "sproot.condition.months": ["jan", "feb", "dec"] },
      );
    });

    it("records the bounds of a date range condition", () => {
      assert.deepInclude(
        conditionAttributes(
          "allOf",
          { kind: "dateRange", id: 1, startMonth: 3, startDate: 15, endMonth: 10, endDate: 1 },
          true,
          null,
        ),
        {
          "sproot.condition.start_month": 3,
          "sproot.condition.start_date": 15,
          "sproot.condition.end_month": 10,
          "sproot.condition.end_date": 1,
        },
      );
    });
  });
});
