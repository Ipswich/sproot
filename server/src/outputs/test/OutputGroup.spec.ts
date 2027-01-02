import { OutputBase } from "../base/OutputBase";
import type { WattsReading } from "../base/PowerReadings";
import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { OutputConfiguration } from "../OutputConfiguration";
import { OutputGroup } from "../OutputGroup";
import { PCA9685 } from "../PCA9685";
import { Pca9685Driver } from "pca9685";

import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { Models } from "@sproot/common/outputs/Models";
import { OutputModeState } from "../OutputModeState";
import { ControlMode, OutputPower } from "../base/IOutputBase";
import { MemoryEventBus } from "../../eventbus/MemoryEventBus";
import { DeviceDataQueryRow } from "@sproot/common/api/v2/QueryTypes";

const createMockOutputsRepo = (): IOutputsRepository => ({
  getAllAsync: async () => [],
  getByIdAsync: async () => [],
  addAsync: async () => 0,
  updateAsync: async () => {},
  deleteAsync: async () => {},
  updateLastOutputStateAsync: async () => {},
  getLastOutputStateAsync: async () => [],
  addOutputStateAsync: async () => {},
  getOutputStatesAsync: async () => [],
  getBucketedOutputStatesAsync: async () => [],
  hasPowerHistoryAsync: async () => false,
  getDataAsync: async () => ({
    xAxis: { field: "time", values: [] },
    data: null as unknown as DeviceDataQueryRow,
  }),
});

const createMockOutputActionsRepo = (): IOutputActionsRepository => ({
  getAllAsync: async () => [],
  getAsync: async () => [],
  addAsync: async () => 0,
  getOutputActionAsync: async () => [],
  getActionsByOutputIdAsync: async () => [],
  updateAsync: async () => {},
  deleteAsync: async () => {},
});

const createMockSubcontrollersRepo = (): ISubcontrollersRepository => ({
  getAllAsync: async () => [],
  addAsync: async () => 0,
  updateAsync: async () => 0,
  deleteAsync: async () => 0,
  setPendingDeviceKeyAsync: async () => 0,
  promotePendingDeviceKeyAsync: async () => 0,
  confirmPendingHotspotPasswordAsync: async () => 0,
});

function stubPca9685DutyCycle() {
  return sinon.stub(Pca9685Driver.prototype, "setDutyCycle").callsFake((...args) => {
    const callback = args[3];
    if (typeof callback === "function") {
      callback(undefined);
    }
  });
}

describe("OutputGroup.ts tests", function () {
  let logger: winston.Logger;
  let eventBus: MemoryEventBus;

  this.beforeEach(() => {
    sinon
      .stub(winston, "createLogger")
      .callsFake(
        () => ({ info: () => {}, error: () => {}, verbose: () => {} }) as unknown as winston.Logger,
      );
    logger = winston.createLogger({ silent: true });
    eventBus = new MemoryEventBus(logger);
  });
  afterEach(() => {
    sinon.restore();
  });

  const outputGroupSettings: OutputConfiguration = {
    id: 1,
    model: Models.OUTPUT_GROUP,
    name: "Test Output Group",
    color: "#FFFFFF",
    automationTimeout: 30,
    address: "",
    pin: "",
    isPwm: false,
    isInvertedPwm: false,
    deviceZoneId: null,
    subcontrollerId: null,
  } as OutputConfiguration;

  it("should set and remove outputs correctly", async function () {
    const mockOutputsRepo = createMockOutputsRepo();
    const mockOutputActionsRepo = createMockOutputActionsRepo();
    const mockSubcontrollersRepo = createMockSubcontrollersRepo();
    sinon.createStubInstance(Pca9685Driver);
    stubPca9685DutyCycle();

    const pca9685 = new PCA9685(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      5,
      5,
      5,
      undefined,
      logger,
    );
    await using outputGroup = await OutputGroup.createInstanceAsync(
      outputGroupSettings,
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      5,
      5,
      5,
      logger,
    );

    // Set some non default values - since this is non-pwm, value will be set to 100
    await outputGroup.updateControlModeAsync(ControlMode.manual);
    await outputGroup.setStateAsync({
      controlMode: ControlMode.manual,
      value: 50,
    } as OutputModeState);
    assert.equal(outputGroup.controlMode, ControlMode.manual);
    assert.equal(outputGroup.value, 100);

    const output1 = await pca9685.createOutputAsync({
      id: 2,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const output2 = await pca9685.createOutputAsync({
      id: 3,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 2",
      pin: "1",
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const output3 = await pca9685.createOutputAsync({
      id: 4,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 3",
      pin: "2",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);

    // Default values
    assert.equal(output1!.controlMode, ControlMode.automatic);
    assert.equal(output2!.controlMode, ControlMode.automatic);
    assert.equal(output1!.value, 0);
    assert.equal(output2!.value, 0);

    assert.isFalse(outputGroup.isPwm);
    await outputGroup.setOutputAsync(output1!);
    await outputGroup.setOutputAsync(output2!);
    assert.isTrue(outputGroup.isPwm);
    assert.lengthOf(Object.keys(outputGroup.outputs), 2);

    // Should immediately apply values to added outputs
    assert.equal(output1!.controlMode, ControlMode.manual);
    assert.equal(output2!.controlMode, ControlMode.manual);
    assert.equal(output1!.value, 100);
    assert.equal(output2!.value, 100);

    await outputGroup.removeOutputAsync(output1!.id);
    // Removing a PWM output should set isPwm to false since the only remaining output is non-PWM
    assert.isFalse(outputGroup.isPwm);
    assert.lengthOf(Object.keys(outputGroup.outputs), 1);

    // This one should set isPwm to true
    await outputGroup.setOutputAsync(output1!);
    assert.isTrue(outputGroup.isPwm);
    assert.equal(output1!.controlMode, ControlMode.manual);
    assert.equal(output1!.value, 100);

    // Setting the state now should respect PWM
    await outputGroup.setStateAsync({
      controlMode: ControlMode.manual,
      value: 50,
    } as OutputModeState);
    await outputGroup.setOutputAsync(output3!);
    assert.equal(outputGroup.controlMode, ControlMode.manual);
    assert.equal(output1!.controlMode, ControlMode.manual);
    assert.equal(output2!.controlMode, ControlMode.manual);
    assert.equal(output3!.controlMode, ControlMode.manual);
    assert.equal(outputGroup.value, 50);
    assert.equal(output1!.value, 50);
    assert.equal(output2!.value, 100);
    assert.equal(output3!.value, 50);
  });

  for (const { groupMode, expectedDutyCycles } of [
    { groupMode: ControlMode.manual, expectedDutyCycles: [0, 0.4] },
    { groupMode: ControlMode.automatic, expectedDutyCycles: [0] },
  ]) {
    it(`gives a child saved in manual the state of its ${groupMode} group`, async function () {
      const dutyCycle = stubPca9685DutyCycle();
      const outputsRepo = createMockOutputsRepo();
      outputsRepo.getLastOutputStateAsync = async (id) => [
        {
          controlMode: id === 1 ? groupMode : ControlMode.manual,
          value: id === 1 ? 40 : 70,
          logTime: new Date(),
        } as OutputModeState,
      ];
      await using pca9685 = new PCA9685(
        eventBus,
        outputsRepo,
        createMockOutputActionsRepo(),
        createMockSubcontrollersRepo(),
        5,
        5,
        5,
        undefined,
        logger,
      );
      await using outputGroup = await OutputGroup.createInstanceAsync(
        outputGroupSettings,
        eventBus,
        outputsRepo,
        createMockOutputActionsRepo(),
        5,
        5,
        5,
        logger,
      );
      const child = await pca9685.createOutputAsync({
        id: 2,
        model: Models.PCA9685,
        address: "0x40",
        name: "child",
        pin: "0",
        isPwm: true,
        isInvertedPwm: false,
        parentOutputId: 1,
      } as OutputConfiguration);

      await outputGroup.setOutputAsync(child!);

      assert.equal(child!.controlMode, groupMode);
      assert.deepEqual(
        dutyCycle.args.map(([, value]) => value),
        expectedDutyCycles,
      );
    });
  }

  it("should set and execute state on all outputs", async function () {
    const mockOutputsRepo = createMockOutputsRepo();
    const mockOutputActionsRepo = createMockOutputActionsRepo();
    const mockSubcontrollersRepo = createMockSubcontrollersRepo();
    sinon.createStubInstance(Pca9685Driver);
    stubPca9685DutyCycle();

    const pca9685 = new PCA9685(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      5,
      5,
      5,
      undefined,
      logger,
    );
    await using outputGroup = await OutputGroup.createInstanceAsync(
      outputGroupSettings,
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      5,
      5,
      5,
      logger,
    );

    const output1 = await pca9685.createOutputAsync({
      id: 2,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const output2 = await pca9685.createOutputAsync({
      id: 3,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 2",
      pin: "1",
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);

    await outputGroup.setOutputAsync(output1!);
    await outputGroup.setOutputAsync(output2!);

    assert.equal(output1?.controlMode, ControlMode.automatic);
    assert.equal(output2?.controlMode, ControlMode.automatic);
    assert.equal(output1?.value, 0);
    assert.equal(output2?.value, 0);

    const setStateSpy1 = sinon.spy(output1!, "setStateAsync");
    const setStateSpy2 = sinon.spy(output2!, "setStateAsync");
    const executeStateSpy1 = sinon.spy(output1!, "executeStateAsync");
    const executeStateSpy2 = sinon.spy(output2!, "executeStateAsync");
    let newState = { controlMode: ControlMode.automatic, value: 70 } as OutputModeState;

    // In automatic, these should not do anything since the outputs control their own automatic state and execution
    await outputGroup.setAndExecuteStateAsync(newState);
    assert.isTrue(
      setStateSpy1.notCalled,
      `setStateAsync was called ${setStateSpy1.callCount} times instead of 0`,
    );
    assert.isTrue(
      setStateSpy2.notCalled,
      `setStateAsync was called ${setStateSpy2.callCount} times instead of 0`,
    );
    assert.equal(output1?.controlMode, ControlMode.automatic);
    assert.equal(output2?.controlMode, ControlMode.automatic);
    assert.equal(output1?.value, 0);
    assert.equal(output2?.value, 0);

    assert.isTrue(
      executeStateSpy1.notCalled,
      `executeStateAsync was called ${executeStateSpy1.callCount} times instead of 0`,
    );
    assert.isTrue(
      executeStateSpy2.notCalled,
      `executeStateAsync was called ${executeStateSpy2.callCount} times instead of 0`,
    );

    newState = { controlMode: ControlMode.manual, value: 70 } as OutputModeState;

    await outputGroup.updateControlModeAsync(ControlMode.manual);
    await outputGroup.setAndExecuteStateAsync(newState);
    assert.isTrue(
      setStateSpy1.calledOnce,
      `setStateAsync was called ${setStateSpy1.callCount} times instead of 1`,
    );
    assert.isTrue(
      setStateSpy2.calledOnce,
      `setStateAsync was called ${setStateSpy2.callCount} times instead of 1`,
    );
    assert.equal(output1?.controlMode, ControlMode.manual);
    assert.equal(output2?.controlMode, ControlMode.manual);
    assert.equal(output1?.value, 70);
    assert.equal(output2?.value, 100);

    assert.isTrue(
      executeStateSpy1.calledThrice,
      `executeStateAsync was called ${executeStateSpy1.callCount} times instead of 3`,
    );
    assert.isTrue(
      executeStateSpy2.calledThrice,
      `executeStateAsync was called ${executeStateSpy2.callCount} times instead of 3`,
    );

    await outputGroup.removeOutputAsync(output1!.id);

    await outputGroup.setAndExecuteStateAsync({
      controlMode: ControlMode.manual,
      value: 0,
    } as OutputModeState);

    // output1 should not have been called again
    assert.isTrue(
      setStateSpy1.calledOnce,
      `setStateAsync was called ${setStateSpy1.callCount} times instead of 1`,
    );
    assert.isTrue(
      executeStateSpy1.calledThrice,
      `executeStateAsync was called ${executeStateSpy1.callCount} times instead of 3`,
    );
    assert.equal(output1?.value, 70);
    // output2 should have been called again
    assert.isTrue(
      setStateSpy2.calledTwice,
      `setStateAsync was called ${setStateSpy2.callCount} times instead of 2`,
    );
    assert.equal(
      executeStateSpy2.callCount,
      4,
      `executeStateAsync was called ${executeStateSpy2.callCount} times instead of 4`,
    );
    assert.equal(output2?.value, 0);
  });

  it("should update control mode on all outputs", async function () {
    const mockOutputsRepo = createMockOutputsRepo();
    const mockOutputActionsRepo = createMockOutputActionsRepo();
    const mockSubcontrollersRepo = createMockSubcontrollersRepo();
    sinon.createStubInstance(Pca9685Driver);
    stubPca9685DutyCycle();

    const pca9685 = new PCA9685(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      5,
      5,
      5,
      undefined,
      logger,
    );
    await using outputGroup = await OutputGroup.createInstanceAsync(
      outputGroupSettings,
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      5,
      5,
      5,
      logger,
    );

    const output1 = await pca9685.createOutputAsync({
      id: 2,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const output2 = await pca9685.createOutputAsync({
      id: 3,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 2",
      pin: "1",
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);

    await outputGroup.setOutputAsync(output1!);
    await outputGroup.setOutputAsync(output2!);

    const updateControlModeSpy1 = sinon.spy(output1!, "updateControlModeAsync");
    const updateControlModeSpy2 = sinon.spy(output2!, "updateControlModeAsync");

    assert.equal(output1?.controlMode, ControlMode.automatic);
    assert.equal(output2?.controlMode, ControlMode.automatic);
    assert.equal(outputGroup.controlMode, ControlMode.automatic);

    await outputGroup.updateControlModeAsync(ControlMode.manual);

    assert.isTrue(updateControlModeSpy1.calledOnce);
    assert.isTrue(updateControlModeSpy2.calledOnce);
    assert.equal(output1?.controlMode, ControlMode.manual);
    assert.equal(output2?.controlMode, ControlMode.manual);
    assert.equal(outputGroup.controlMode, ControlMode.manual);
  });

  describe("power", () => {
    const NO_READING = { watts: null, volts: null, amps: null, isPartial: false, logTime: null };
    const reading = (watts: number, logTime = "2026-01-01T00:00:00.000Z"): OutputPower => ({
      watts,
      volts: 120,
      amps: 1,
      isPartial: false,
      logTime: new Date(logTime),
    });

    async function createGroupAsync(
      children: {
        power: OutputPower | null;
        minuteWatts?: number | null;
        isMeterUnknown?: boolean;
        latestWatts?: WattsReading | null;
      }[],
    ): Promise<OutputGroup> {
      const group = await OutputGroup.createInstanceAsync(
        outputGroupSettings,
        eventBus,
        createMockOutputsRepo(),
        createMockOutputActionsRepo(),
        5,
        5,
        5,
        logger,
      );
      children.forEach(
        ({ power, minuteWatts = null, isMeterUnknown = false, latestWatts = null }, index) => {
          group.outputs[index + 2] = {
            id: index + 2,
            power,
            isMeterUnknown,
            latestWatts,
            minutePower: { watts: minuteWatts, volts: 120, amps: 1 },
          } as unknown as OutputBase;
        },
      );
      return group;
    }

    it("adds up watts, and leaves volts and amps empty", async () => {
      const group = await createGroupAsync([
        { power: reading(100, "2026-01-01T00:00:10.000Z"), minuteWatts: 90 },
        { power: reading(20, "2026-01-01T00:00:05.000Z"), minuteWatts: 0 },
      ]);

      assert.deepEqual(group.outputData.power, {
        watts: 120,
        volts: null,
        amps: null,
        isPartial: false,
        logTime: new Date("2026-01-01T00:00:05.000Z"),
      });
      assert.deepEqual(group.minutePower, { watts: 90, volts: null, amps: null });
    });

    it("has no reading when a child with a meter has none", async () => {
      const group = await createGroupAsync([
        { power: reading(100), minuteWatts: 90 },
        { power: NO_READING },
      ]);

      assert.deepEqual(group.power, NO_READING);
      assert.isNull(group.minutePower.watts);
    });

    it("keeps the minute when a child only lacks a current reading", async () => {
      const group = await createGroupAsync([
        { power: reading(100), minuteWatts: 90 },
        { power: NO_READING, minuteWatts: 10 },
      ]);

      assert.isNull(group.power!.watts);
      assert.equal(group.minutePower.watts, 100);
    });

    it("skips children without a meter, and says the watts are partial", async () => {
      const group = await createGroupAsync([
        { power: reading(100), minuteWatts: 90 },
        { power: null },
      ]);

      assert.equal(group.power!.watts, 100);
      assert.isTrue(group.power!.isPartial);
      assert.equal(group.minutePower.watts, 90);
    });

    it("skips children that may not have a meter, and says the watts are partial", async () => {
      const group = await createGroupAsync([
        { power: reading(100), minuteWatts: 90 },
        { power: NO_READING, isMeterUnknown: true },
      ]);

      assert.equal(group.power!.watts, 100);
      assert.isTrue(group.power!.isPartial);
      assert.equal(group.minutePower.watts, 90);
    });

    it("has no reading while it is unknown whether any child has a meter", async () => {
      const group = await createGroupAsync([{ power: NO_READING, isMeterUnknown: true }]);

      assert.deepEqual(group.power, NO_READING);
      assert.isNull(group.minutePower.watts);
    });

    describe("latest watts", () => {
      const latest = (watts: number, time: string, isSettled = true): WattsReading => ({
        watts,
        readAt: new Date(time),
        isSettled,
      });
      const early = "2026-01-01T00:00:00.000Z";
      const late = "2026-01-01T00:00:10.000Z";
      const cases: {
        name: string;
        children: { power: OutputPower | null; latestWatts: WattsReading | null }[];
        expected: WattsReading | null;
      }[] = [
        {
          name: "add up, as old as the oldest reading",
          children: [
            { power: reading(1), latestWatts: latest(100, late) },
            { power: NO_READING, latestWatts: latest(20, early) },
          ],
          expected: latest(120, early),
        },
        {
          name: "are not settled while a child's are not",
          children: [
            { power: reading(1), latestWatts: latest(100, early) },
            { power: reading(1), latestWatts: latest(20, early, false) },
          ],
          expected: latest(120, early, false),
        },
        {
          name: "are missing while a child with a meter has none",
          children: [
            { power: reading(1), latestWatts: latest(100, early) },
            { power: NO_READING, latestWatts: null },
          ],
          expected: null,
        },
        {
          name: "leave out a child without a meter",
          children: [
            { power: null, latestWatts: null },
            { power: reading(1), latestWatts: latest(100, early) },
          ],
          expected: latest(100, early),
        },
        {
          name: "are missing when no child has a meter",
          children: [{ power: null, latestWatts: null }],
          expected: null,
        },
      ];
      for (const { name, children, expected } of cases) {
        it(name, async () => {
          assert.deepEqual((await createGroupAsync(children)).latestWatts, expected);
        });
      }
    });

    it("has no power when no child has a meter", async () => {
      const group = await createGroupAsync([{ power: null }]);

      assert.isNull(group.power);
      assert.isNull(group.minutePower.watts);
    });
  });
});
