import { assert } from "chai";
import * as sinon from "sinon";
import {
  AUTOMATION_INFO_METRIC,
  AUTOMATION_MET_METRIC,
  EntityNameSource,
  observeAutomationsMet,
  observeEntityNames,
  OUTPUT_INFO_METRIC,
  SENSOR_INFO_METRIC,
  SUBCONTROLLER_INFO_METRIC,
} from "../EntityMetrics";
import { InMemoryTelemetry } from "./InMemoryTelemetry";

describe("EntityMetrics", () => {
  let telemetry: InMemoryTelemetry;
  let stopObserving: (() => void) | undefined;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
  });

  afterEach(async () => {
    stopObserving?.();
    stopObserving = undefined;
    await telemetry.unregisterAsync();
  });

  describe("observeEntityNames", () => {
    function createSource() {
      return {
        getSensorsAsync: sinon.stub().resolves([{ id: 1, name: "Bench" }]),
        getOutputsAsync: sinon.stub().resolves([{ id: 2, name: "Fan" }]),
        getSubcontrollersAsync: sinon.stub().resolves([{ id: 3, name: "Shelf" }]),
        getAutomationsAsync: sinon.stub().resolves([{ id: 4, name: "Cool down" }]),
      } satisfies EntityNameSource;
    }

    it("reports the name of each entity by id", async () => {
      stopObserving = observeEntityNames(createSource());

      assert.deepEqual(await telemetry.getDataPointsAsync(SENSOR_INFO_METRIC), [
        { attributes: { "sproot.sensor.id": 1, "sproot.sensor.name": "Bench" }, value: 1 },
      ]);
      assert.deepEqual(await telemetry.getDataPointsAsync(OUTPUT_INFO_METRIC), [
        { attributes: { "sproot.output.id": 2, "sproot.output.name": "Fan" }, value: 1 },
      ]);
      assert.deepEqual(await telemetry.getDataPointsAsync(SUBCONTROLLER_INFO_METRIC), [
        {
          attributes: { "sproot.subcontroller.id": 3, "sproot.subcontroller.name": "Shelf" },
          value: 1,
        },
      ]);
      assert.deepEqual(await telemetry.getDataPointsAsync(AUTOMATION_INFO_METRIC), [
        {
          attributes: { "sproot.automation.id": 4, "sproot.automation.name": "Cool down" },
          value: 1,
        },
      ]);
    });

    it("reports a previous name, and the name of an entity that is gone, as 0", async () => {
      const source = createSource();
      stopObserving = observeEntityNames(source);
      await telemetry.getMetricsAsync();

      source.getOutputsAsync.resolves([{ id: 2, name: "Exhaust fan" }]);
      source.getSensorsAsync.resolves([]);

      assert.deepEqual(
        await telemetry.getSumValuesAsync(OUTPUT_INFO_METRIC, "sproot.output.name"),
        {
          Fan: 0,
          "Exhaust fan": 1,
        },
      );
      assert.deepEqual(
        await telemetry.getSumValuesAsync(SENSOR_INFO_METRIC, "sproot.sensor.name"),
        {
          Bench: 0,
        },
      );
    });

    it("still reports the other names when one kind fails to load", async () => {
      const source = createSource();
      source.getOutputsAsync.rejects(new Error("database is down"));
      stopObserving = observeEntityNames(source);

      assert.deepEqual(await telemetry.getDataPointsAsync(OUTPUT_INFO_METRIC), []);
      assert.lengthOf(await telemetry.getDataPointsAsync(SENSOR_INFO_METRIC), 1);
      assert.lengthOf(await telemetry.getDataPointsAsync(AUTOMATION_INFO_METRIC), 1);
    });

    it("stops loading names once it stops observing", async () => {
      const source = createSource();
      const stop = observeEntityNames(source);

      await telemetry.getMetricsAsync();
      stop();
      await telemetry.getMetricsAsync();

      assert.equal(source.getSensorsAsync.callCount, 1);
    });
  });

  describe("observeAutomationsMet", () => {
    function getMetAsync() {
      return telemetry.getSumValuesAsync(AUTOMATION_MET_METRIC, "sproot.automation.id");
    }

    it("reports 1 only for enabled automations whose conditions are met", async () => {
      stopObserving = observeAutomationsMet(() => [
        { id: 1, enabled: true, isTriggered: true },
        { id: 2, enabled: true, isTriggered: false },
        { id: 3, enabled: false, isTriggered: true },
      ]);

      assert.deepEqual(await getMetAsync(), { "1": 1, "2": 0, "3": 0 });
    });

    it("reports an automation that is gone as 0", async () => {
      let automations = [{ id: 1, enabled: true, isTriggered: true }];
      stopObserving = observeAutomationsMet(() => automations);
      assert.deepEqual(await getMetAsync(), { "1": 1 });

      automations = [];

      assert.deepEqual(await getMetAsync(), { "1": 0 });
    });

    it("stops reading the automations once it stops observing", async () => {
      const getAutomations = sinon.stub().returns([]);
      const stop = observeAutomationsMet(getAutomations);

      await telemetry.getMetricsAsync();
      stop();
      await telemetry.getMetricsAsync();

      assert.equal(getAutomations.callCount, 1);
    });
  });
});
