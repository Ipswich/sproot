import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { OutputConfiguration } from "../../OutputConfiguration";
import type { IOutputActionsRepository } from "../../../database/repositories/automations/actions/IOutputActionsRepository";
import type { IOutputsRepository } from "../../../database/repositories/outputs/IOutputsRepository";
import { MemoryEventBus } from "../../../eventbus/MemoryEventBus";
import { OutputBase } from "../OutputBase";

class TestOutput extends OutputBase {
  override async executeStateAsync(): Promise<void> {}
}

describe("OutputBase updateDataStoresAsync", () => {
  let addOutputStateAsync: sinon.SinonStub;
  let logger: { info: sinon.SinonStub; error: sinon.SinonStub };
  let output: TestOutput;

  beforeEach(() => {
    addOutputStateAsync = sinon.stub().resolves();
    logger = { info: sinon.stub(), error: sinon.stub() };
    const outputLogger = logger as unknown as winston.Logger;
    output = new TestOutput(
      { id: 3, model: "PCA9685", address: "0x40", pin: "1", isPwm: true } as OutputConfiguration,
      new MemoryEventBus(outputLogger),
      { addOutputStateAsync } as Partial<IOutputsRepository> as IOutputsRepository,
      {} as IOutputActionsRepository,
      5,
      5,
      5,
      outputLogger,
    );
  });

  it("stores the state in the cache and the database", async () => {
    await output.updateDataStoresAsync();

    sinon.assert.calledOnce(addOutputStateAsync);
    assert.lengthOf(output.getCachedReadings(), 1);
    sinon.assert.notCalled(logger.error);
  });

  it("logs and throws a failed database write, and still caches the state", async () => {
    const failure = new Error("connection lost");
    addOutputStateAsync.rejects(failure);

    let thrown: unknown;
    try {
      await output.updateDataStoresAsync();
    } catch (error) {
      thrown = error;
    }

    assert.equal(thrown, failure);
    assert.isTrue(
      logger.error.calledWithMatch("Error adding state to database for output", {
        "sproot.output.id": 3,
      }),
    );
    assert.lengthOf(output.getCachedReadings(), 1);
  });

  it("stores the minute's power with the state", async () => {
    const minutePower = { watts: 12.5, volts: 120, amps: null };
    sinon.stub(output, "minutePower").get(() => minutePower);

    await output.updateDataStoresAsync();

    sinon.assert.calledOnceWithMatch(addOutputStateAsync, { id: 3, ...minutePower });
  });

  it("stores empty power for an output without a meter", async () => {
    await output.updateDataStoresAsync();

    assert.isNull(output.power);
    sinon.assert.calledOnceWithMatch(addOutputStateAsync, { watts: null, volts: null, amps: null });
  });
});
