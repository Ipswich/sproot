import { ControlMode } from "../base/IOutputBase";
import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { DeviceDataQueryRow } from "@sproot/common/api/v2/QueryTypes";
import { PCA9685, PCA9685Output } from "../PCA9685";
import { OutputConfiguration } from "../OutputConfiguration";
import { OutputModeState } from "../OutputModeState";
import { Pca9685Driver } from "pca9685";
import i2cBus, { I2CBus } from "i2c-bus";

import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { OutputBase } from "../base/OutputBase";
import { OutputGroup } from "../OutputGroup";
import { Models } from "@sproot/common/outputs/Models";
import { MemoryEventBus } from "../../eventbus/MemoryEventBus";
import { AutomationsEvaluatedEvent } from "../../eventbus/events/automations/AutomationsEvaluatedEvent";
import { triggeredPayload } from "../../test/stubs";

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

const mockOutputsRepo = createMockOutputsRepo();
const mockOutputActionsRepo = createMockOutputActionsRepo();
const mockSubcontrollersRepo = createMockSubcontrollersRepo();

function stubPca9685DutyCycle() {
  return sinon.stub(Pca9685Driver.prototype, "setDutyCycle").callsFake((...args) => {
    const callback = args[3];
    if (typeof callback === "function") {
      callback(undefined);
    }
  });
}

const ON_STEP_HIGH = 0x07;
const OFF_STEP_HIGH = 0x09;
const ALL_OFF_STEP_HIGH = 0xfd;
const FULL_ON_OR_OFF = 0x10;

/** Holds the registers of one PCA9685 in memory, under the real driver. */
class FakePca9685Bus {
  isMissing = false;
  readonly missingChannels = new Set<number>();
  #registers = new Map<number, number>();

  constructor() {
    sinon.stub(i2cBus, "openSync").returns({
      writeByte: this.#writeByte,
      readByte: (_address: number, register: number, callback: (...args: unknown[]) => void) =>
        setImmediate(() => callback(this.#error(), this.#registers.get(register) ?? 0)),
    } as unknown as I2CBus);
  }

  isFullyOn(channel: number): boolean {
    return this.#isFull(ON_STEP_HIGH, channel) && !this.#isFull(OFF_STEP_HIGH, channel);
  }

  isFullyOff(channel: number): boolean {
    return this.#isFull(OFF_STEP_HIGH, channel);
  }

  #isFull(register: number, channel: number): boolean {
    return ((this.#registers.get(register + 4 * channel) ?? 0) & FULL_ON_OR_OFF) !== 0;
  }

  #error(channel?: number): Error | null {
    return this.isMissing || (channel !== undefined && this.missingChannels.has(channel))
      ? new Error("EREMOTEIO, Remote I/O error")
      : null;
  }

  #writeByte = (
    _address: number,
    register: number,
    byte: number,
    callback: (error: Error | null) => void,
  ) => {
    setImmediate(() => {
      const error = this.#error(Math.floor((register - 0x06) / 4));
      if (!error) {
        if (register === ALL_OFF_STEP_HIGH) {
          for (let channel = 0; channel < 16; channel++) {
            this.#registers.set(OFF_STEP_HIGH + 4 * channel, byte);
          }
        } else {
          this.#registers.set(register, byte);
        }
      }
      callback(error);
    });
  };
}

describe("PCA9685.ts tests", function () {
  afterEach(() => {
    sinon.restore();
  });

  for (const { isPwm, expectedDutyCycles } of [
    { isPwm: true, expectedDutyCycles: [0.1, 0.4] },
    { isPwm: false, expectedDutyCycles: [1, 0] },
  ]) {
    it(`sends a curve to a ${isPwm ? "PWM" : "non-PWM"} output`, async function () {
      const dutyCycle = stubPca9685DutyCycle();
      const logger = {
        info: () => {},
        error: () => {},
        debug: () => {},
        verbose: () => {},
      } as unknown as winston.Logger;
      const eventBus = new MemoryEventBus(logger);
      const actions = createMockOutputActionsRepo();
      actions.getActionsByOutputIdAsync = async () => [
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: null,
          curve: {
            input: "timeOfDay",
            points: [
              { time: "08:00", level: 10, transition: "linear" },
              { time: "09:00", level: 70, transition: "step" },
            ],
          },
          precedence: "Normal",
        },
      ];
      await using pca9685 = new PCA9685(
        eventBus,
        mockOutputsRepo,
        actions,
        mockSubcontrollersRepo,
        5,
        5,
        5,
        undefined,
        logger,
      );
      await pca9685.createOutputAsync({
        id: 1,
        model: Models.PCA9685,
        address: "0x40",
        name: "test output",
        pin: "0",
        isPwm,
        isInvertedPwm: false,
        automationTimeout: 600,
      } as OutputConfiguration);
      dutyCycle.resetHistory();

      const evaluateAsync = async (minutes: number, isTriggered: boolean) => {
        const triggered = new Map(
          isTriggered
            ? [
                [
                  1,
                  {
                    automationId: 1,
                    automationName: "Curve",
                    operator: "or" as const,
                    conditions: { allOf: [], anyOf: [], oneOf: [] },
                  },
                ],
              ]
            : [],
        );
        await eventBus.publishAsync(
          new AutomationsEvaluatedEvent(
            triggeredPayload(triggered),
            new Date(2026, 4, 10, 8, minutes),
          ),
        );
        await new Promise((resolve) => setImmediate(resolve));
      };
      await evaluateAsync(0, true);
      await evaluateAsync(30, true);
      await evaluateAsync(33, false);

      assert.deepEqual(
        dutyCycle.args.map(([, value]) => value),
        expectedDutyCycles,
      );
    });
  }

  describe("restoring a saved manual value", function () {
    const logger = winston.createLogger({ silent: true });

    for (const { name, value, isPwm, isInvertedPwm, expectedDutyCycles } of [
      {
        name: "a PWM output",
        value: 40,
        isPwm: true,
        isInvertedPwm: false,
        expectedDutyCycles: [0, 0.4],
      },
      {
        name: "a relay",
        value: 100,
        isPwm: false,
        isInvertedPwm: false,
        expectedDutyCycles: [0, 1],
      },
      {
        name: "an inverted output",
        value: 0,
        isPwm: true,
        isInvertedPwm: true,
        expectedDutyCycles: [1],
      },
    ]) {
      it(`sends it to ${name} on creation`, async function () {
        const dutyCycle = stubPca9685DutyCycle();
        const outputsRepo = createMockOutputsRepo();
        outputsRepo.getLastOutputStateAsync = async () => [
          { controlMode: ControlMode.manual, value, logTime: new Date() } as OutputModeState,
        ];
        await using pca9685 = new PCA9685(
          new MemoryEventBus(logger),
          outputsRepo,
          mockOutputActionsRepo,
          mockSubcontrollersRepo,
          5,
          5,
          5,
          undefined,
          logger,
        );

        const output = await pca9685.createOutputAsync({
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output",
          pin: "3",
          isPwm,
          isInvertedPwm,
        } as OutputConfiguration);

        assert.equal(output!.value, value);
        assert.deepEqual(
          dutyCycle.args.map(([pin, dutyCycle]) => [pin, dutyCycle]),
          expectedDutyCycles.map((expected) => [3, expected]),
        );
      });
    }
  });

  describe("with the real driver on a fake I2C bus", function () {
    const logger = winston.createLogger({ silent: true });
    let bus: FakePca9685Bus;
    let pca9685: PCA9685;
    let outputsRepo: IOutputsRepository;

    beforeEach(() => {
      bus = new FakePca9685Bus();
      outputsRepo = createMockOutputsRepo();
      pca9685 = new PCA9685(
        new MemoryEventBus(logger),
        outputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        5,
        5,
        5,
        undefined,
        logger,
      );
    });

    const createOutputAsync = async (output: Partial<OutputConfiguration> = {}) =>
      (await pca9685.createOutputAsync({
        id: 1,
        model: Models.PCA9685,
        address: "0x40",
        name: "test output",
        pin: "3",
        isPwm: true,
        isInvertedPwm: false,
        ...output,
      } as OutputConfiguration))!;

    const automatic = (value: number) =>
      ({ value, controlMode: ControlMode.automatic, logTime: new Date() }) as OutputModeState;

    const waitForBusAsync = () => new Promise((resolve) => setTimeout(resolve, 50));

    it("settles a write to a missing board, and sends the value again later", async function () {
      const output = await createOutputAsync();
      bus.isMissing = true;

      await output.setAndExecuteStateAsync(automatic(100));
      assert.isNull(output.state.lastValue);

      bus.isMissing = false;
      await output.executeStateAsync();
      assert.equal(output.state.lastValue, 100);
      assert.isTrue(bus.isFullyOn(3));
    });

    it("fails only the write that did not reach the board", async function () {
      const output = await createOutputAsync();
      const other = await createOutputAsync({ id: 2, pin: "4" });
      bus.missingChannels.add(3);

      await Promise.all([
        output.setAndExecuteStateAsync(automatic(100)),
        other.setAndExecuteStateAsync(automatic(100)),
      ]);

      assert.isNull(output.state.lastValue);
      assert.equal(other.state.lastValue, 100);
      assert.isTrue(bus.isFullyOn(4));
    });

    it("creates and disposes an output while the board is missing", async function () {
      bus.isMissing = true;
      const output = await createOutputAsync({ isInvertedPwm: true });
      assert.isNull(output.state.lastValue);

      await pca9685.disposeOutputAsync(output);

      assert.isEmpty(pca9685.outputs);
    });

    it("sends the off value once a board that was missing at creation answers", async function () {
      bus.isMissing = true;
      const output = await createOutputAsync({ isInvertedPwm: true });
      bus.isMissing = false;

      await output.executeStateAsync();

      assert.isTrue(bus.isFullyOn(3));
    });

    it("creates an output with a saved manual value while the board is missing", async function () {
      bus.isMissing = true;
      outputsRepo.getLastOutputStateAsync = async () => [
        { controlMode: ControlMode.manual, value: 100, logTime: new Date() } as OutputModeState,
      ];
      const output = await createOutputAsync();
      assert.equal(output.value, 100);
      assert.isNull(output.state.lastValue);

      bus.isMissing = false;
      await output.executeStateAsync();

      assert.isTrue(bus.isFullyOn(3));
    });

    it("adds an output to a manual group while the board is missing", async function () {
      bus.isMissing = true;
      const outputsRepo = createMockOutputsRepo();
      outputsRepo.getLastOutputStateAsync = async () => [
        { controlMode: ControlMode.manual, value: 40, logTime: new Date() } as OutputModeState,
      ];
      await using group = await OutputGroup.createInstanceAsync(
        { id: 9, model: Models.OUTPUT_GROUP, name: "group" } as OutputConfiguration,
        new MemoryEventBus(logger),
        outputsRepo,
        mockOutputActionsRepo,
        5,
        5,
        5,
        logger,
      );
      const output = await createOutputAsync({ parentOutputId: 9 });

      await group.setOutputAsync(output);

      assert.equal(output.value, 40);
      assert.isNull(output.state.lastValue);
    });

    it("turns an inverted output off when it is created", async function () {
      await createOutputAsync({ isInvertedPwm: true });

      assert.isTrue(bus.isFullyOn(3));
    });

    it("turns off a channel that a deleted inverted output left at full duty", async function () {
      await createOutputAsync({ id: 2, pin: "4" });
      await pca9685.disposeOutputAsync(await createOutputAsync({ isInvertedPwm: true }));
      assert.isTrue(bus.isFullyOn(3));

      await createOutputAsync();

      assert.isTrue(bus.isFullyOff(3));
    });

    it("turns an inverted output off when it is disposed", async function () {
      const output = await createOutputAsync({ isInvertedPwm: true });
      await output.setAndExecuteStateAsync(automatic(100));
      assert.isTrue(bus.isFullyOff(3));

      await pca9685.disposeOutputAsync(output);

      assert.isTrue(bus.isFullyOn(3));
    });

    it("keeps a value sent right after the output is created", async function () {
      const output = await createOutputAsync();
      await output.setAndExecuteStateAsync(automatic(100));
      await waitForBusAsync();

      assert.isTrue(bus.isFullyOn(3));
    });
  });

  it("should create and delete PCA9685 outputs", async function () {
    sinon.createStubInstance(Pca9685Driver);
    sinon
      .stub(winston, "createLogger")
      .callsFake(
        () => ({ info: () => {}, warn: () => {}, error: () => {} }) as unknown as winston.Logger,
      );
    const logger = winston.createLogger();
    const eventBus = new MemoryEventBus(logger);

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
    // disposing with nothing shouldn't cause issues
    await pca9685.disposeOutputAsync({} as OutputBase);

    const output1 = await pca9685.createOutputAsync({
      id: 1,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const output2 = await pca9685.createOutputAsync({
      id: 2,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 2",
      pin: "1",
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const output3 = await pca9685.createOutputAsync({
      id: 3,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 3",
      pin: "2",
      isPwm: true,
      isInvertedPwm: true,
    } as OutputConfiguration);
    const output4 = await pca9685.createOutputAsync({
      id: 4,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 4",
      pin: "3",
      isPwm: false,
      isInvertedPwm: true,
    } as OutputConfiguration);
    assert.equal(Object.keys(pca9685.outputs).length, 4);
    assert.exists(pca9685.outputs["4"]);
    assert.equal(pca9685.usedPins["0x40"]!.length, 4);
    assert.exists(pca9685.boardRecord["0x40"]);

    // Dispose 1 output
    await pca9685.disposeOutputAsync(output4!);
    assert.equal(Object.keys(pca9685.outputs).length, 3);
    assert.equal(pca9685.usedPins["0x40"]!.length, 3);
    assert.isUndefined(pca9685.outputs["4"]);

    const filteredDevices = await pca9685.getAvailableDevices("0x40");
    assert.deepEqual(filteredDevices[0]?.pins, [
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
      "11",
      "12",
      "13",
      "14",
      "15",
    ]);

    const unfilteredDevices = await pca9685.getAvailableDevices("0x40", false);
    assert.lengthOf(unfilteredDevices[0]?.pins ?? [], 16);

    // disposing with a non existent pin should also not cause issues
    await pca9685.disposeOutputAsync({ pin: "3", address: "0x40" } as OutputBase);

    // Dispose the rest
    await pca9685.disposeOutputAsync(output1!);
    await pca9685.disposeOutputAsync(output2!);
    await pca9685.disposeOutputAsync(output3!);
    assert.equal(Object.keys(pca9685.outputs).length, 0);
    assert.isUndefined(pca9685.usedPins["0x40"]);
    assert.isUndefined(pca9685.boardRecord["0x40"]);
  });

  it("should return output data (no functions)", async function () {
    sinon.createStubInstance(Pca9685Driver);
    sinon
      .stub(winston, "createLogger")
      .callsFake(
        () => ({ info: () => {}, warn: () => {}, error: () => {} }) as unknown as winston.Logger,
      );
    const logger = winston.createLogger();
    const eventBus = new MemoryEventBus(logger);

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
    await pca9685.createOutputAsync({
      id: 1,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const outputData = pca9685.outputData;

    assert.equal(outputData["1"]!["name"], "test output 1");
    assert.equal(outputData["1"]!["pin"], "0");
    assert.equal(outputData["1"]!["isPwm"], true);
    assert.equal(outputData["1"]!["isInvertedPwm"], false);
    assert.exists((pca9685.outputs["1"]! as PCA9685Output)["pca9685"]);
    assert.exists(pca9685.outputs["1"]!["outputsRepository"]);
  });

  it("should update and apply states with respect to control mode", async function () {
    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: () => {},
          error: () => {},
          verbose: () => {},
          debug: () => {},
        }) as unknown as winston.Logger,
    );
    const logger = winston.createLogger();
    sinon.createStubInstance(Pca9685Driver);
    const setDutyCycleStub = stubPca9685DutyCycle();
    const eventBus = new MemoryEventBus(logger);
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
    await pca9685.createOutputAsync({
      id: 1,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);

    setDutyCycleStub.resetHistory();

    //Automatic High
    await pca9685.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.automatic,
      logTime: new Date(),
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.automatic.value, 100);
    assert.equal(setDutyCycleStub.callCount, 1);
    assert.equal(setDutyCycleStub.getCall(0).args[0], 0);
    assert.equal(setDutyCycleStub.getCall(0).args[1], 1);

    //Automatic Low
    await pca9685.setAndExecuteStateAsync("1", {
      value: 0,
      controlMode: ControlMode.automatic,
      logTime: new Date(),
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.automatic.value, 0);
    assert.equal(setDutyCycleStub.callCount, 2);
    assert.equal(setDutyCycleStub.getCall(1).args[0], 0);
    assert.equal(setDutyCycleStub.getCall(1).args[1], 0);

    //Swap to Manual (+0 execution call, manual is also low)
    await pca9685.updateControlModeAsync("1", ControlMode.manual);
    assert.equal(setDutyCycleStub.callCount, 2);

    //Manual High
    await pca9685.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.manual,
      logTime: new Date(),
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.manual.value, 100);
    assert.equal(setDutyCycleStub.callCount, 3);
    assert.equal(setDutyCycleStub.getCall(2).args[0], 0);
    assert.equal(setDutyCycleStub.getCall(2).args[1], 1);

    //Automatic Low (+1 execution call, switching back to automatic mode (high -> low)
    await pca9685.updateControlModeAsync("1", ControlMode.automatic);
    assert.equal(setDutyCycleStub.callCount, 4);
    assert.equal(setDutyCycleStub.getCall(3).args[0], 0);
    assert.equal(setDutyCycleStub.getCall(3).args[1], 0);

    //Automatic Low (+0 execution call, switching back to automatic mode (low -> low))
    await pca9685.updateControlModeAsync("1", ControlMode.automatic);
    assert.equal(setDutyCycleStub.callCount, 4);

    //Inverted PWM Execution
    await pca9685.createOutputAsync({
      id: 1,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: true,
    } as OutputConfiguration);

    setDutyCycleStub.resetHistory();
    await pca9685.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.automatic.value, 100);
    assert.equal(setDutyCycleStub.callCount, 1);
    assert.equal(setDutyCycleStub.getCall(0).args[0], 0);
    assert.equal(setDutyCycleStub.getCall(0).args[1], 0);

    //PWM error handling
    await pca9685.setAndExecuteStateAsync("1", {
      value: -1,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.automatic.value, 0);
    assert.equal(setDutyCycleStub.callCount, 2);

    await pca9685.setAndExecuteStateAsync("1", {
      value: 101,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.automatic.value, 100);
    assert.equal(setDutyCycleStub.callCount, 3);

    //Non-PWM error handling
    await pca9685.createOutputAsync({
      id: 2,
      model: Models.PCA9685,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);

    setDutyCycleStub.resetHistory();

    //Execute non-pwm output (not 0 or 100, but should get normalized to "100" since its not 0)
    await pca9685.setAndExecuteStateAsync("2", {
      value: 75,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(setDutyCycleStub.callCount, 1);
  });
});
