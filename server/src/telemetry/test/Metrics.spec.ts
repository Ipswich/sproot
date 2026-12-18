import { assert } from "chai";
import * as sinon from "sinon";
import { Histogram } from "@opentelemetry/sdk-metrics";
import {
  AUTOMATION_EVALUATION_DURATION_METRIC,
  AUTOMATION_OUTPUT_ACTIONS_METRIC,
  AUTOMATION_TRIGGERS_METRIC,
  AUTOMATIONS_TRIGGERED_METRIC,
  CRON_RUN_DURATION_METRIC,
  CRON_SKIPS_METRIC,
  DURATION_BUCKETS_SECONDS,
  EVENT_BUS_EVENTS_METRIC,
  EVENT_BUS_HANDLER_DURATION_METRIC,
  OUTPUT_STATE_CHANGES_METRIC,
  recordAutomationEvaluation,
  recordCronRun,
  recordCronSkip,
  recordEventHandled,
  recordEventPublished,
  recordOutputAction,
  recordOutputStateChange,
  recordSensorRead,
  recordSubcontrollerMdnsFailure,
  recordSubcontrollerRequest,
  SENSOR_READ_DURATION_METRIC,
  SUBCONTROLLER_MDNS_FAILURES_METRIC,
  SUBCONTROLLER_REQUEST_DURATION_METRIC,
  startDurationTimer,
} from "../Metrics";
import { InMemoryTelemetry } from "./InMemoryTelemetry";

describe("Metrics", () => {
  let telemetry: InMemoryTelemetry;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
  });

  afterEach(async () => {
    sinon.restore();
    await telemetry.unregisterAsync();
  });

  describe("startDurationTimer", () => {
    it("gives the seconds elapsed since it started", () => {
      const now = sinon.stub(performance, "now");
      now.onFirstCall().returns(1_000);
      now.onSecondCall().returns(3_500);

      const elapsedSeconds = startDurationTimer();

      assert.equal(elapsedSeconds(), 2.5);
    });
  });

  describe("recordSensorRead", () => {
    it("records the read time by sensor, model and outcome in second buckets", async () => {
      recordSensorRead({ id: 4, model: "BME280" }, 0.02, "success");
      recordSensorRead({ id: 4, model: "BME280" }, 0.03, "success");
      recordSensorRead({ id: 5, model: "DS18B20" }, 1.5, "failure");

      assert.sameDeepMembers(await telemetry.getHistogramCountsAsync(SENSOR_READ_DURATION_METRIC), [
        {
          "sproot.sensor.id": 4,
          "sproot.sensor.model": "BME280",
          "sproot.outcome": "success",
          count: 2,
        },
        {
          "sproot.sensor.id": 5,
          "sproot.sensor.model": "DS18B20",
          "sproot.outcome": "failure",
          count: 1,
        },
      ]);
      const [point] = await telemetry.getDataPointsAsync<Histogram>(SENSOR_READ_DURATION_METRIC);
      assert.deepEqual(point!.value.buckets.boundaries, DURATION_BUCKETS_SECONDS);
    });
  });

  describe("recordOutputStateChange", () => {
    it("counts state changes by output, model, control mode and outcome", async () => {
      const output = { id: 2, model: "PCA9685" };
      recordOutputStateChange(output, "automatic", "success");
      recordOutputStateChange(output, "automatic", "success");
      recordOutputStateChange(output, "manual", "failure");

      const points = await telemetry.getDataPointsAsync(OUTPUT_STATE_CHANGES_METRIC);

      assert.sameDeepMembers(
        points.map((point): Record<string, unknown> => ({
          ...point.attributes,
          value: point.value,
        })),
        [
          {
            "sproot.output.id": 2,
            "sproot.output.model": "PCA9685",
            "sproot.output.control_mode": "automatic",
            "sproot.outcome": "success",
            value: 2,
          },
          {
            "sproot.output.id": 2,
            "sproot.output.model": "PCA9685",
            "sproot.output.control_mode": "manual",
            "sproot.outcome": "failure",
            value: 1,
          },
        ],
      );
    });
  });

  describe("recordCronRun and recordCronSkip", () => {
    it("records run times and skips by job", async () => {
      recordCronRun("backup", 12, "success");
      recordCronRun("automations", 0.01, "failure");
      recordCronSkip("automations");
      recordCronSkip("automations");

      const runs = await telemetry.getDataPointsAsync<Histogram>(CRON_RUN_DURATION_METRIC);
      const skips = await telemetry.getSumValuesAsync(CRON_SKIPS_METRIC, "sproot.cron.job");

      assert.sameDeepMembers(
        runs.map((point): Record<string, unknown> => ({
          ...point.attributes,
          sum: point.value.sum,
        })),
        [
          { "sproot.cron.job": "backup", "sproot.outcome": "success", sum: 12 },
          { "sproot.cron.job": "automations", "sproot.outcome": "failure", sum: 0.01 },
        ],
      );
      assert.deepEqual(skips, { automations: 2 });
    });
  });

  describe("recordAutomationEvaluation", () => {
    it("records the evaluation time, the automations met now and each new trigger", async () => {
      recordAutomationEvaluation(0.004, 2, [7, 8]);
      recordAutomationEvaluation(0.006, 3, [9]);

      const [duration] = await telemetry.getDataPointsAsync<Histogram>(
        AUTOMATION_EVALUATION_DURATION_METRIC,
      );
      const triggered = await telemetry.getDataPointsAsync(AUTOMATIONS_TRIGGERED_METRIC);
      const triggers = await telemetry.getSumValuesAsync(
        AUTOMATION_TRIGGERS_METRIC,
        "sproot.automation.id",
      );

      assert.equal(duration!.value.count, 2);
      assert.deepEqual(
        triggered.map((point) => point.value),
        [3],
      );
      assert.deepEqual(triggers, { "7": 1, "8": 1, "9": 1 });
    });

    it("records no triggers when no automation became met", async () => {
      recordAutomationEvaluation(0.004, 1, []);

      assert.deepEqual(await telemetry.getDataPointsAsync(AUTOMATION_TRIGGERS_METRIC), []);
    });
  });

  describe("recordOutputAction", () => {
    it("counts output actions by output and outcome, with the reason when blocked", async () => {
      recordOutputAction(2, "applied", undefined);
      recordOutputAction(2, "applied", undefined);
      recordOutputAction(2, "blocked", "timeout");

      assert.sameDeepMembers(await telemetry.getDataPointsAsync(AUTOMATION_OUTPUT_ACTIONS_METRIC), [
        { attributes: { "sproot.output.id": 2, "sproot.outcome": "applied" }, value: 2 },
        {
          attributes: {
            "sproot.output.id": 2,
            "sproot.outcome": "blocked",
            "sproot.automation.block_reason": "timeout",
          },
          value: 1,
        },
      ]);
    });
  });

  describe("recordEventPublished", () => {
    it("counts published events by event type", async () => {
      recordEventPublished("sensors.modified");
      recordEventPublished("sensors.modified");
      recordEventPublished("outputs.modified");

      assert.deepEqual(
        await telemetry.getSumValuesAsync(EVENT_BUS_EVENTS_METRIC, "sproot.event.type"),
        { "sensors.modified": 2, "outputs.modified": 1 },
      );
    });
  });

  describe("recordEventHandled", () => {
    it("records handler time by event type and outcome in second buckets", async () => {
      recordEventHandled("sensors.modified", 0.002, "success");
      recordEventHandled("sensors.modified", 0.003, "success");
      recordEventHandled("outputs.modified", 0.5, "failure");

      assert.sameDeepMembers(
        await telemetry.getHistogramCountsAsync(EVENT_BUS_HANDLER_DURATION_METRIC),
        [
          { "sproot.event.type": "sensors.modified", "sproot.outcome": "success", count: 2 },
          { "sproot.event.type": "outputs.modified", "sproot.outcome": "failure", count: 1 },
        ],
      );
      const [point] = await telemetry.getDataPointsAsync<Histogram>(
        EVENT_BUS_HANDLER_DURATION_METRIC,
      );
      assert.deepEqual(point!.value.buckets.boundaries, DURATION_BUCKETS_SECONDS);
    });
  });

  describe("recordSubcontrollerRequest", () => {
    it("records request time by subcontroller, op and outcome, with the error code of a failure", async () => {
      recordSubcontrollerRequest(1, "ping", 0.02);
      recordSubcontrollerRequest(1, "ping", 0.03);
      recordSubcontrollerRequest(1, "bme280Read", 0.3, "timeout");
      recordSubcontrollerRequest(2, "ping", 0.01, "not_connected");

      assert.sameDeepMembers(
        await telemetry.getHistogramCountsAsync(SUBCONTROLLER_REQUEST_DURATION_METRIC),
        [
          {
            "sproot.subcontroller.id": 1,
            "sproot.esp32.op": "ping",
            "sproot.outcome": "success",
            count: 2,
          },
          {
            "sproot.subcontroller.id": 1,
            "sproot.esp32.op": "bme280Read",
            "sproot.outcome": "failure",
            "sproot.esp32.error.code": "timeout",
            count: 1,
          },
          {
            "sproot.subcontroller.id": 2,
            "sproot.esp32.op": "ping",
            "sproot.outcome": "failure",
            "sproot.esp32.error.code": "not_connected",
            count: 1,
          },
        ],
      );
      const [point] = await telemetry.getDataPointsAsync<Histogram>(
        SUBCONTROLLER_REQUEST_DURATION_METRIC,
      );
      assert.deepEqual(point!.value.buckets.boundaries, DURATION_BUCKETS_SECONDS);
    });
  });

  describe("recordSubcontrollerMdnsFailure", () => {
    it("counts mDNS resolution failures by subcontroller", async () => {
      recordSubcontrollerMdnsFailure(1);
      recordSubcontrollerMdnsFailure(1);
      recordSubcontrollerMdnsFailure(2);

      assert.deepEqual(
        await telemetry.getSumValuesAsync(
          SUBCONTROLLER_MDNS_FAILURES_METRIC,
          "sproot.subcontroller.id",
        ),
        { "1": 2, "2": 1 },
      );
    });
  });
});
