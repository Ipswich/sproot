import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { SDBOutput } from "@sproot/common/database/SDBOutput";
import { ControlMode } from "@sproot/common/outputs/IOutputBase";
import type { IOutputsRepository } from "../../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../../database/repositories/automations/actions/IOutputActionsRepository";
import { MemoryEventBus } from "../../../eventbus/MemoryEventBus";
import { OUTPUT_STATE_CHANGES_METRIC } from "../../../telemetry/Metrics";
import { InMemoryTelemetry } from "../../../telemetry/test/InMemoryTelemetry";
import { OutputBase } from "../OutputBase";

/** Sends each state to `sendAsync`, which the test sets. */
class TestOutput extends OutputBase {
  readonly sendAsync = sinon.stub<[number], Promise<void>>().resolves();

  constructor(logger: winston.Logger) {
    super(
      { id: 3, model: "PCA9685", address: "0x40", pin: "1", isPwm: true } as SDBOutput,
      new MemoryEventBus(logger),
      { updateLastOutputStateAsync: sinon.stub().resolves() } as unknown as IOutputsRepository,
      {} as IOutputActionsRepository,
      5,
      5,
      5,
      logger,
    );
  }

  override async executeStateAsync(forceExecution = false): Promise<void> {
    await this.executeStateHelperAsync((value) => this.sendAsync(value), forceExecution);
  }
}

describe("OutputBase state change metrics", () => {
  let telemetry: InMemoryTelemetry;
  let logger: { verbose: sinon.SinonStub; error: sinon.SinonStub };
  let output: TestOutput;

  beforeEach(async () => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
    logger = { verbose: sinon.stub(), error: sinon.stub() };
    output = new TestOutput(logger as unknown as winston.Logger);
    output.state.updateControlMode(ControlMode.manual);
    await output.setStateAsync({ controlMode: ControlMode.manual, value: 60, logTime: "" });
  });

  afterEach(async () => {
    sinon.restore();
    await telemetry.unregisterAsync();
  });

  function getStateChangesAsync() {
    return telemetry.getSumValuesAsync(OUTPUT_STATE_CHANGES_METRIC, "sproot.outcome");
  }

  it("counts a state sent to the output as a success", async () => {
    await output.executeStateAsync();

    const [point] = await telemetry.getDataPointsAsync(OUTPUT_STATE_CHANGES_METRIC);
    assert.deepEqual(point?.attributes, {
      "sproot.output.id": 3,
      "sproot.output.model": "PCA9685",
      "sproot.output.control_mode": "manual",
      "sproot.outcome": "success",
    });
    assert.equal(point?.value, 1);
  });

  it("counts a state the output rejects as a failure", async () => {
    output.sendAsync.rejects(new Error("I2C write failed"));

    await output.executeStateAsync();

    assert.deepEqual(await getStateChangesAsync(), { failure: 1 });
    assert.isTrue(logger.error.calledOnce);
  });

  it("counts nothing when the state has not changed", async () => {
    await output.executeStateAsync();
    await output.executeStateAsync();

    assert.deepEqual(await getStateChangesAsync(), { success: 1 });
    assert.equal(output.sendAsync.callCount, 1);
  });
});
