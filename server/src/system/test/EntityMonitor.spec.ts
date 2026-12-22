import { assert } from "chai";
import * as sinon from "sinon";
import type { AutomationService } from "../../automation/AutomationService";
import {
  AUTOMATION_INFO_METRIC,
  AUTOMATION_MET_METRIC,
  OUTPUT_INFO_METRIC,
  SENSOR_INFO_METRIC,
  SUBCONTROLLER_INFO_METRIC,
} from "../../telemetry/EntityMetrics";
import { InMemoryTelemetry } from "../../telemetry/test/InMemoryTelemetry";
import { MockSprootDB } from "../../test/stubs";
import { EntityMonitor } from "../EntityMonitor";

describe("EntityMonitor", () => {
  let telemetry: InMemoryTelemetry;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
  });

  afterEach(async () => {
    await telemetry.unregisterAsync();
  });

  it("reports names and met automations until it is disposed", async () => {
    const getAllSensorsAsync = sinon.stub().resolves([{ id: 1, name: "Bench" }]);
    const sprootDB = {
      sensors: { getAllAsync: getAllSensorsAsync },
      outputs: { getAllAsync: sinon.stub().resolves([{ id: 2, name: "Fan" }]) },
      subcontrollers: { getAllAsync: sinon.stub().resolves([{ id: 3, name: "Shelf" }]) },
    } as unknown as MockSprootDB;
    const automationService = {
      getAutomations: () => [{ id: 4, name: "Cool down", enabled: true, isTriggered: true }],
    } as unknown as AutomationService;

    const monitor = new EntityMonitor(sprootDB, automationService);

    for (const [metric, entity, name] of [
      [SENSOR_INFO_METRIC, "sensor", "Bench"],
      [OUTPUT_INFO_METRIC, "output", "Fan"],
      [SUBCONTROLLER_INFO_METRIC, "subcontroller", "Shelf"],
      [AUTOMATION_INFO_METRIC, "automation", "Cool down"],
    ] as const) {
      const names = await telemetry.getSumValuesAsync(metric, `sproot.${entity}.name`);
      assert.deepEqual(names, { [name]: 1 });
    }
    assert.deepEqual(
      await telemetry.getSumValuesAsync(AUTOMATION_MET_METRIC, "sproot.automation.id"),
      { "4": 1 },
    );

    const readsBeforeDispose = getAllSensorsAsync.callCount;
    monitor[Symbol.dispose]();
    await telemetry.getMetricsAsync();
    assert.equal(getAllSensorsAsync.callCount, readsBeforeDispose);
  });
});
