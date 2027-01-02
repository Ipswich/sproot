import { ControlMode } from "../base/IOutputBase";
import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { DeviceDataQueryRow } from "@sproot/common/api/v2/QueryTypes";
import { TPLinkSmartPlugs, TPLinkPlug } from "../TPLinkSmartPlugs";
import { OutputConfiguration } from "../OutputConfiguration";
import { OutputModeState } from "../OutputModeState";
import { OutputActionConfiguration } from "../../automation/outputs/OutputActionConfiguration";
import { Device as SimulatedDevice, UdpServer } from "tplink-smarthome-simulator";
import { Client, Plug } from "tplink-smarthome-api";

import chai, { assert } from "chai";
import chaiAsPromised from "chai-as-promised";
chai.use(chaiAsPromised);
import { EventEmitter } from "events";
import * as sinon from "sinon";
import winston from "winston";
import { OutputBase } from "../base/OutputBase";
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

describe("tplinkPlug.ts tests", async function () {
  const simulatedHS300 = new SimulatedDevice({
    model: "hs300",
    address: "127.0.0.1",
    port: 9999,
    responseDelay: 0,
  });
  this.beforeAll(async () => {
    await simulatedHS300.start();
    await UdpServer.start();
  });
  this.afterAll(async () => {
    UdpServer.stop();
    await simulatedHS300.stop();
  });

  afterEach(() => {
    sinon.restore();
  });

  it("should create and delete TPLink Smart Plugs outputs", async function () {
    const logger = winston.createLogger({ silent: true });
    const eventBus = new MemoryEventBus(logger);

    await using tplinkSmartPlugs = new TPLinkSmartPlugs(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      5,
      5,
      5,
      logger,
      5000,
      "127.0.0.1",
    );

    // disposing with nothing shouldn't cause issues
    await tplinkSmartPlugs.disposeOutputAsync({} as OutputBase);
    const output1 = await tplinkSmartPlugs.createOutputAsync({
      id: 1,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 1",
      pin: simulatedHS300.children[0]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const output2 = await tplinkSmartPlugs.createOutputAsync({
      id: 2,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 2",
      pin: simulatedHS300.children[1]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const output3 = await tplinkSmartPlugs.createOutputAsync({
      id: 3,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 3",
      pin: simulatedHS300.children[2]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const output4 = await tplinkSmartPlugs.createOutputAsync({
      id: 4,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 4",
      pin: simulatedHS300.children[3]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);

    assert.equal(Object.keys(tplinkSmartPlugs.outputs).length, 4);
    assert.exists(tplinkSmartPlugs.outputs["4"]);
    assert.equal(tplinkSmartPlugs.usedPins["127.0.0.1"]!.length, 4);
    assert.exists(tplinkSmartPlugs.boardRecord["127.0.0.1"]);

    tplinkSmartPlugs.outputs["1"]?.state.updateControlMode(ControlMode.manual);
    tplinkSmartPlugs.outputs["2"]?.state.updateControlMode(ControlMode.manual);
    await tplinkSmartPlugs.outputs["2"]?.setAndExecuteStateAsync({
      value: 0,
      controlMode: ControlMode.manual,
      logTime: new Date(),
    } as OutputModeState);

    // Dispose 1 output
    await tplinkSmartPlugs.disposeOutputAsync(output4!);
    assert.equal(Object.keys(tplinkSmartPlugs.outputs).length, 3);
    assert.equal(tplinkSmartPlugs.usedPins["127.0.0.1"]!.length, 3);
    assert.isUndefined(tplinkSmartPlugs.outputs["4"]);

    // Disposing with a non existent pin should also not cause issues
    await tplinkSmartPlugs.disposeOutputAsync({ pin: "3", address: "127.0.0.1" } as OutputBase);

    // Dispose the rest
    await tplinkSmartPlugs.disposeOutputAsync(output1!);
    await tplinkSmartPlugs.disposeOutputAsync(output2!);
    await tplinkSmartPlugs.disposeOutputAsync(output3!);
    assert.equal(Object.keys(tplinkSmartPlugs.outputs).length, 0);
    assert.isUndefined(tplinkSmartPlugs.usedPins["127.0.0.1"]);
    assert.isUndefined(tplinkSmartPlugs.boardRecord["127.0.0.1"]);
  });

  it("available TPLink Smart Plugs should be tracked", async function () {
    const logger = winston.createLogger({ silent: true });
    const eventBus = new MemoryEventBus(logger);
    await using tplinkSmartPlugs = new TPLinkSmartPlugs(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      5,
      5,
      5,
      logger,
      5000,
      "127.0.0.1",
    );

    // No devices should be available at first - takes a hot sec for events to get emitted
    assert.equal((await tplinkSmartPlugs.getAvailableDevices()).length, 0);

    // Wait a moment for the device to be detected
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal((await tplinkSmartPlugs.getAvailableDevices()).length, 6);

    const output1 = await tplinkSmartPlugs.createOutputAsync({
      id: 1,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 1",
      pin: simulatedHS300.children[0]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);

    assert.equal((await tplinkSmartPlugs.getAvailableDevices()).length, 5);
    assert.equal((await tplinkSmartPlugs.getAvailableDevices(undefined, false)).length, 6);
    await tplinkSmartPlugs.disposeOutputAsync(output1!);

    assert.equal((await tplinkSmartPlugs.getAvailableDevices()).length, 6);
  });

  it("creation should skip outputs that are already being created", async function () {
    const warnStub = sinon.stub();
    sinon
      .stub(winston, "createLogger")
      .callsFake(
        () => ({ info: () => {}, warn: warnStub, error: () => {} }) as unknown as winston.Logger,
      );
    const logger = winston.createLogger();
    const eventBus = new MemoryEventBus(logger);

    await using tplinkSmartPlugs = new TPLinkSmartPlugs(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      5,
      5,
      5,
      logger,
      50,
      "127.0.0.1",
    );

    await tplinkSmartPlugs.createOutputAsync({
      id: 1,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 1",
      pin: simulatedHS300.children[0]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);
    await Promise.allSettled([
      tplinkSmartPlugs.createOutputAsync({
        id: 1,
        model: "TPLINK_SMART_PLUG",
        address: simulatedHS300.address,
        name: "test output 1",
        pin: simulatedHS300.children[0]?.sysinfo.id,
        isPwm: false,
        isInvertedPwm: false,
      } as OutputConfiguration),
      tplinkSmartPlugs.createOutputAsync({
        id: 1,
        model: "TPLINK_SMART_PLUG",
        address: simulatedHS300.address,
        name: "test output 1",
        pin: simulatedHS300.children[0]?.sysinfo.id,
        isPwm: false,
        isInvertedPwm: false,
      } as OutputConfiguration),
      tplinkSmartPlugs.createOutputAsync({
        id: 1,
        model: "TPLINK_SMART_PLUG",
        address: simulatedHS300.address,
        name: "test output 1",
        pin: simulatedHS300.children[0]?.sysinfo.id,
        isPwm: false,
        isInvertedPwm: false,
      } as OutputConfiguration),
    ]);

    assert.equal(warnStub.callCount, 2);
    await tplinkSmartPlugs.createOutputAsync({
      id: 1,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 1",
      pin: simulatedHS300.children[0]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);

    assert.equal(warnStub.callCount, 2); // No warnings - output should be successfully created as a single call (no interfering runs).
  });

  it("should return output data (no functions)", async function () {
    const logger = winston.createLogger({ silent: true });
    const eventBus = new MemoryEventBus(logger);

    await using tplinkSmartPlugs = new TPLinkSmartPlugs(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      5,
      5,
      5,
      logger,
      50,
      "127.0.0.1",
    );

    await tplinkSmartPlugs.createOutputAsync({
      id: 1,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 1",
      pin: simulatedHS300.children[0]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const outputData = tplinkSmartPlugs.outputData;

    assert.equal(outputData["1"]!["name"], "test output 1");
    assert.equal(outputData["1"]!["pin"], simulatedHS300.children[0]?.sysinfo.id);
    assert.equal(outputData["1"]!["isPwm"], false);
    assert.equal(outputData["1"]!["isInvertedPwm"], false);
    assert.notExists((tplinkSmartPlugs.outputs["1"]! as TPLinkPlug).tplinkPlug);
    assert.exists(tplinkSmartPlugs.outputs["1"]!["outputsRepository"]);

    // The client takes a moment to find the plug. The output then picks it up from the registry's
    // events.
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.exists((tplinkSmartPlugs.outputs["1"]! as TPLinkPlug).tplinkPlug);
  });

  it("should update and apply states with respect to control mode", async function () {
    const logger = winston.createLogger({ silent: true });
    const setStatePowerStub = sinon.stub(Plug.prototype, "setPowerState").resolves(true);
    const waitForCallCountAsync = async (expectedCount: number) => {
      for (let attempt = 0; attempt < 20; attempt++) {
        if (setStatePowerStub.callCount >= expectedCount) {
          return;
        }

        await new Promise((resolve) => setTimeout(resolve, 10));
      }

      assert.fail(
        `Timed out waiting for setPowerState call count ${expectedCount}; got ${setStatePowerStub.callCount}`,
      );
    };
    const eventBus = new MemoryEventBus(logger);
    await using tplinkSmartPlugs = new TPLinkSmartPlugs(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      5,
      5,
      5,
      logger,
      50,
      "127.0.0.1",
    );
    await tplinkSmartPlugs.createOutputAsync({
      id: 1,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 1",
      pin: simulatedHS300.children[0]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);

    // The client takes a moment to find the plug. The output then picks it up from the registry's
    // events.
    await new Promise((resolve) => setTimeout(resolve, 200));

    //Automatic High
    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.automatic,
      logTime: new Date(),
    } as OutputModeState);
    await waitForCallCountAsync(1);
    assert.equal(tplinkSmartPlugs.outputs["1"]?.state.automatic.value, 100);
    assert.equal(setStatePowerStub.getCall(0).args[0], true);
    assert.equal(setStatePowerStub.callCount, 1);

    //Automatic Low
    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: 0,
      controlMode: ControlMode.automatic,
      logTime: new Date(),
    } as OutputModeState);
    await waitForCallCountAsync(2);
    assert.equal(tplinkSmartPlugs.outputs["1"]?.state.automatic.value, 0);
    assert.equal(setStatePowerStub.getCall(1).args[0], false);
    assert.equal(setStatePowerStub.callCount, 2);

    //Swap to Manual (+0 execution call, manual is also low)
    await tplinkSmartPlugs.updateControlModeAsync("1", ControlMode.manual);
    assert.equal(tplinkSmartPlugs.outputs["1"]?.state.manual.value, 0);
    assert.equal(setStatePowerStub.callCount, 2);

    //Manual High
    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.manual,
      logTime: new Date(),
    } as OutputModeState);
    await waitForCallCountAsync(3);
    assert.equal(tplinkSmartPlugs.outputs["1"]?.state.manual.value, 100);
    assert.equal(setStatePowerStub.callCount, 3);
    assert.equal(setStatePowerStub.getCall(2).args[0], true);

    //Automatic Low (+1 execution call, switching back to automatic mode (low -> high))
    await tplinkSmartPlugs.updateControlModeAsync("1", ControlMode.automatic);
    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: 0,
      controlMode: ControlMode.automatic,
      logTime: new Date(),
    } as OutputModeState);
    await waitForCallCountAsync(4);
    assert.equal(setStatePowerStub.callCount, 4);
    assert.equal(setStatePowerStub.getCall(3).args[0], false);

    //Automatic Low (+0 execution call, switching back to automatic mode (low -> low))
    await tplinkSmartPlugs.updateControlModeAsync("1", ControlMode.automatic);
    assert.equal(setStatePowerStub.callCount, 4);

    //Inverted PWM Execution (Overwrite existing sensor here)
    await tplinkSmartPlugs.createOutputAsync({
      id: 1,
      model: "TPLINK_SMART_PLUG",
      name: "test output 1",
      pin: simulatedHS300.children[0]?.sysinfo.id,
      isPwm: true,
      isInvertedPwm: true,
    } as OutputConfiguration);

    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(tplinkSmartPlugs.outputs["1"]?.state.automatic.value, 100);
    assert.equal(setStatePowerStub.callCount, 5);
    assert.equal(setStatePowerStub.getCall(4).args[0], false);

    //PWM error handling
    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: -1,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(tplinkSmartPlugs.outputs["1"]?.state.automatic.value, 0);
    assert.equal(setStatePowerStub.callCount, 6);

    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: 101,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(tplinkSmartPlugs.outputs["1"]?.state.automatic.value, 100);
    assert.equal(setStatePowerStub.callCount, 7);

    //Non-PWM error handling
    await tplinkSmartPlugs.createOutputAsync({
      id: 2,
      model: "TPLINK_SMART_PLUG",
      name: "test output 1",
      pin: simulatedHS300.children[0]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);

    //Execute non-pwm output (not 0 or 100, but should get normalized to "100" since its not 0)
    await tplinkSmartPlugs.setAndExecuteStateAsync("2", {
      value: 75,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(setStatePowerStub.callCount, 8);
  });

  it("should handle power-on and power-off events", async function () {
    const infoStub = sinon.stub();
    const warnStub = sinon.stub();
    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: infoStub,
          warn: warnStub,
          error: () => {},
          verbose: () => {},
        }) as unknown as winston.Logger,
    );
    const logger = winston.createLogger();
    const eventBus = new MemoryEventBus(logger);
    const setStatePowerStub = sinon.stub(Plug.prototype, "setPowerState").resolves(true);
    await using tplinkSmartPlugs = new TPLinkSmartPlugs(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      5,
      5,
      5,
      logger,
      5000,
      "127.0.0.1",
    );
    const plug = await tplinkSmartPlugs.createOutputAsync({
      id: 1,
      model: "TPLINK_SMART_PLUG",
      name: "test output 1",
      pin: simulatedHS300.children[0]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);

    // The client takes a moment to find the plug.
    await new Promise((resolve) => setTimeout(resolve, 200));

    // Some simple "If we're in manual, does it update the state to reflect this?"
    await plug!.updateControlModeAsync(ControlMode.manual);

    assert.isAtLeast(infoStub.callCount, 1);
    assert.equal(plug!.controlMode, ControlMode.manual);
    assert.equal(plug!.value, 0);

    (tplinkSmartPlugs.outputs["1"] as TPLinkPlug).tplinkPlug?.emit("power-on");
    await new Promise((r) => setTimeout(r, 10));
    assert.isAtLeast(infoStub.callCount, 2);
    assert.equal(plug!.controlMode, ControlMode.manual);
    assert.equal(plug!.value, 100);

    await new Promise((r) => setTimeout(r, 10)); // Wait for any debounced calls to finish
    (tplinkSmartPlugs.outputs["1"] as TPLinkPlug).tplinkPlug?.emit("power-off");
    await new Promise((r) => setTimeout(r, 10));
    assert.isAtLeast(infoStub.callCount, 3);
    assert.equal(plug!.controlMode, ControlMode.manual);
    assert.equal(plug!.value, 0);

    // Some simple "If we're in automatic, does it reapply the state we were just in?"
    await plug!.updateControlModeAsync(ControlMode.automatic);
    await plug!.setAndExecuteStateAsync({
      controlMode: ControlMode.automatic,
      value: 100,
    } as OutputModeState);
    assert.equal(plug!.controlMode, ControlMode.automatic);
    assert.equal(plug!.value, 100);
    assert.isAtLeast(setStatePowerStub.callCount, 1);
    assert.equal(setStatePowerStub.lastCall.args[0], true);

    const callCountAfterInitialAutomaticExecution = setStatePowerStub.callCount;
    (tplinkSmartPlugs.outputs["1"] as TPLinkPlug).tplinkPlug?.emit("power-off");
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(plug!.controlMode, ControlMode.automatic);
    assert.equal(plug!.value, 100);
    assert.isAtLeast(setStatePowerStub.callCount, callCountAfterInitialAutomaticExecution + 1);
    assert.equal(setStatePowerStub.lastCall.args[0], true);

    await new Promise((r) => setTimeout(r, 10)); // Wait for any debounced calls to finish
    const callCountAfterPowerOff = setStatePowerStub.callCount;
    (tplinkSmartPlugs.outputs["1"] as TPLinkPlug).tplinkPlug?.emit("power-on");
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(plug!.controlMode, ControlMode.automatic);
    assert.equal(plug!.value, 100);
    assert.isAtLeast(setStatePowerStub.callCount, callCountAfterPowerOff + 1);
    assert.equal(setStatePowerStub.lastCall.args[0], true);

    // Without forcing an execution in the listener, the following sequence
    // would fail to turn the output off.
    await plug!.setAndExecuteStateAsync({
      controlMode: ControlMode.automatic,
      value: 0,
    } as OutputModeState);

    const callCountBeforeRedundantOff = setStatePowerStub.callCount;
    await plug!.setAndExecuteStateAsync({
      controlMode: ControlMode.automatic,
      value: 0,
    } as OutputModeState);

    assert.isAtLeast(setStatePowerStub.callCount, callCountBeforeRedundantOff);
    assert.equal(plug!.controlMode, ControlMode.automatic);
    assert.equal(plug!.value, 0);
    assert.equal(setStatePowerStub.lastCall.args[0], false);

    (tplinkSmartPlugs.outputs["1"] as TPLinkPlug).tplinkPlug?.emit("power-on");
    await new Promise((r) => setTimeout(r, 10));

    assert.isAtLeast(setStatePowerStub.callCount, callCountBeforeRedundantOff + 1);
    assert.equal(plug!.controlMode, ControlMode.automatic);
    assert.equal(plug!.value, 0);
    assert.equal(setStatePowerStub.lastCall.args[0], false);
  });

  it("should preserve automatic actions across offline and online events", async function () {
    const logger = winston.createLogger({ silent: true });
    const setStatePowerStub = sinon.stub(Plug.prototype, "setPowerState").resolves(true);
    const waitForCallCountAsync = async (expectedCount: number) => {
      for (let attempt = 0; attempt < 20; attempt++) {
        if (setStatePowerStub.callCount >= expectedCount) {
          return;
        }

        await new Promise((resolve) => setTimeout(resolve, 10));
      }

      assert.fail(
        `Timed out waiting for setPowerState call count ${expectedCount}; got ${setStatePowerStub.callCount}`,
      );
    };
    const mockOutputsRepo = createMockOutputsRepo();
    const mockOutputActionsRepo = createMockOutputActionsRepo();
    const mockSubcontrollersRepo = createMockSubcontrollersRepo();
    sinon.stub(mockOutputActionsRepo, "getActionsByOutputIdAsync").resolves([
      {
        id: 1,
        automationId: 1,
        outputId: 1,
        value: 100,
        precedence: "Normal",
      },
    ] as OutputActionConfiguration[]);
    const eventBus = new MemoryEventBus(logger);

    await using tplinkSmartPlugs = new TPLinkSmartPlugs(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      5,
      5,
      5,
      logger,
      50,
      "127.0.0.1",
    );

    await tplinkSmartPlugs.createOutputAsync({
      id: 1,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 1",
      pin: simulatedHS300.children[0]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);

    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.exists(tplinkSmartPlugs.outputs["1"]);
    assert.exists((tplinkSmartPlugs.outputs["1"] as TPLinkPlug).tplinkPlug);

    const plug = (tplinkSmartPlugs.outputs["1"] as TPLinkPlug).tplinkPlug!;
    tplinkSmartPlugs.plugRegistry.unregister(plug.childId!);

    assert.exists(tplinkSmartPlugs.outputs["1"]);
    assert.notExists((tplinkSmartPlugs.outputs["1"] as TPLinkPlug).tplinkPlug);

    tplinkSmartPlugs.plugRegistry.register(plug);

    assert.exists(tplinkSmartPlugs.outputs["1"]);
    assert.exists((tplinkSmartPlugs.outputs["1"] as TPLinkPlug).tplinkPlug);

    const callCountBeforeTrigger = setStatePowerStub.callCount;
    await eventBus.publishAsync(
      new AutomationsEvaluatedEvent(
        triggeredPayload(
          new Map([
            [
              1,
              {
                automationId: 1,
                automationName: "testAutomation",
                operator: "or",
                conditions: { allOf: [], anyOf: [], oneOf: [] },
              },
            ],
          ]),
        ),
      ),
    );

    await waitForCallCountAsync(callCountBeforeTrigger + 1);
    assert.isAtLeast(setStatePowerStub.callCount, callCountBeforeTrigger + 1);
    assert.equal(setStatePowerStub.lastCall.args[0], true);
  });

  describe("traffic to one device", function () {
    const logger = winston.createLogger({ silent: true });

    async function createStripAsync(controlMode: ControlMode, logTo = logger) {
      const smartPlugs = new TPLinkSmartPlugs(
        new MemoryEventBus(logTo),
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        5,
        5,
        5,
        logTo,
        5000,
        "127.0.0.1",
      );
      for (let attempt = 0; !smartPlugs.getHosts().length && attempt < 100; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      const outputs: TPLinkPlug[] = [];
      for (const [index, child] of simulatedHS300.children.entries()) {
        const output = (await smartPlugs.createOutputAsync({
          id: index + 1,
          model: "TPLINK_SMART_PLUG",
          address: simulatedHS300.address,
          name: `test output ${index + 1}`,
          pin: child.sysinfo.id,
          isPwm: false,
          isInvertedPwm: false,
          parentOutputId: null,
        } as OutputConfiguration)) as TPLinkPlug;
        await output.updateControlModeAsync(controlMode);
        output.state.updateLastState(output.tplinkPlug!.relayState ? 100 : 0);
        outputs.push(output);
      }
      return { smartPlugs, outputs };
    }

    type ReceivedCommand = { type: "read" | "switch"; childId: string; connection: number };

    /** Records the commands that arrive at the strip. With `isSilent` it answers none of them. */
    function recordCommands(strip = { isSilent: false }) {
      const commands: ReceivedCommand[] = [];
      const networking = simulatedHS300.deviceNetworking;
      const listener = ({
        protocol,
        message,
        remotePort,
      }: {
        protocol: string;
        message: string;
        remotePort: number;
      }) => {
        if (protocol === "tcp") {
          commands.push({
            type: message.includes("set_relay_state") ? "switch" : "read",
            childId: JSON.parse(message).context.child_ids[0],
            connection: remotePort,
          });
        }
      };
      networking.on("data", listener);
      const process = simulatedHS300.processTcpMessage.bind(simulatedHS300);
      sinon
        .stub(simulatedHS300, "processTcpMessage")
        .callsFake((message) =>
          strip.isSilent
            ? ({ response: undefined, responseForLog: "" } as unknown as ReturnType<typeof process>)
            : process(message),
        );
      return { commands, stop: () => networking.off("data", listener) };
    }

    const setAsync = (output: TPLinkPlug, controlMode: ControlMode, value: number) =>
      output.setAndExecuteStateAsync({ value, controlMode, logTime: new Date() });
    const oppositeOf = (output: TPLinkPlug) => (output.tplinkPlug!.relayState ? 0 : 100);
    const connectionsOf = (commands: ReceivedCommand[]) =>
      new Set(commands.map(({ connection }) => connection)).size;

    it("reads every outlet of a strip over one connection", async function () {
      const { smartPlugs, outputs } = await createStripAsync(ControlMode.automatic);
      await using _smartPlugs = smartPlugs;
      const { commands, stop } = recordCommands();

      await smartPlugs.updatePowerAsync();
      stop();

      assert.deepEqual(
        commands.map(({ type, childId }) => [type, childId]),
        outputs.map(({ pin }) => ["read", pin]),
      );
      assert.equal(connectionsOf(commands), 1);
      assert.isTrue(outputs.every(({ power }) => power!.watts !== null));
    });

    it("switches every outlet over one connection, before the reads that are waiting", async function () {
      const { smartPlugs, outputs } = await createStripAsync(ControlMode.automatic);
      await using _smartPlugs = smartPlugs;
      const { commands, stop } = recordCommands();
      const expected = outputs.map(oppositeOf);

      const reads = outputs.map((output) => output.readPowerAsync());
      const switches = outputs.map((output, index) =>
        setAsync(output, ControlMode.automatic, expected[index]!),
      );
      await Promise.all([...reads, ...switches]);
      stop();

      assert.deepEqual(
        commands.map(({ type }) => type),
        ["read", ...Array(6).fill("switch"), ...Array(5).fill("read")],
      );
      assert.equal(connectionsOf(commands), 1);
      assert.deepEqual(
        outputs.map(({ tplinkPlug }) => (tplinkPlug!.relayState ? 100 : 0)),
        expected,
      );
    });

    it("sends an automatic change once", async function () {
      const { smartPlugs, outputs } = await createStripAsync(ControlMode.automatic);
      await using _smartPlugs = smartPlugs;
      const { commands, stop } = recordCommands();

      await setAsync(outputs[0]!, ControlMode.automatic, oppositeOf(outputs[0]!));
      await outputs[1]!.readPowerAsync();
      stop();

      assert.deepEqual(
        commands.map(({ type }) => type),
        ["switch", "read"],
      );
    });

    it("sends an automatic value again after the plug was switched externally", async function () {
      const { smartPlugs, outputs } = await createStripAsync(ControlMode.automatic);
      await using _smartPlugs = smartPlugs;
      const output = outputs[0]!;
      await setAsync(output, ControlMode.automatic, 100);
      const { commands, stop } = recordCommands();

      output.tplinkPlug!.emit("power-off");
      await output.readPowerAsync();
      stop();

      assert.deepEqual(
        commands.map(({ type }) => type),
        ["switch", "read"],
      );
      assert.equal(output.value, 100);
    });

    it("retries failed automatic changes once every 5 seconds per device, and all of them once it answers", async function () {
      const { smartPlugs, outputs } = await createStripAsync(ControlMode.automatic);
      await using _smartPlugs = smartPlugs;
      const failed = outputs.slice(0, 2);
      const expected = failed.map(oppositeOf);
      const strip = { isSilent: true };
      const { commands, stop } = recordCommands(strip);
      const executeAsync = () => Promise.all(failed.map((output) => output.executeStateAsync()));

      await Promise.all(
        failed.map((output, index) => setAsync(output, ControlMode.automatic, expected[index]!)),
      );
      assert.lengthOf(commands, 6);
      await executeAsync();
      assert.lengthOf(commands, 6);

      const clock = sinon.useFakeTimers({ now: Date.now(), toFake: ["Date"] });
      clock.tick(5000);
      await executeAsync();
      assert.lengthOf(commands, 7);

      strip.isSilent = false;
      clock.tick(5000);
      await executeAsync();
      assert.lengthOf(commands, 8);
      await executeAsync();
      assert.lengthOf(commands, 9);
      await executeAsync();
      stop();

      assert.lengthOf(commands, 9);
      assert.deepEqual(
        failed.map(({ tplinkPlug }) => (tplinkPlug!.relayState ? 100 : 0)),
        expected,
      );
    }).timeout(10_000);

    it("sends a new automatic value and a manual change without waiting", async function () {
      const { smartPlugs, outputs } = await createStripAsync(ControlMode.automatic);
      await using _smartPlugs = smartPlugs;
      const output = outputs[0]!;
      const value = oppositeOf(output);
      const setPowerState = sinon.stub(output.tplinkPlug!, "setPowerState");
      setPowerState.rejects(new Error("timeout"));
      await setAsync(output, ControlMode.automatic, value);
      await output.executeStateAsync();
      assert.equal(setPowerState.callCount, 3);

      await setAsync(output, ControlMode.automatic, 100 - value);
      assert.equal(setPowerState.callCount, 6);

      await output.setStateAsync({
        value: 100 - value,
        controlMode: ControlMode.manual,
        logTime: new Date(),
      });
      await output.updateControlModeAsync(ControlMode.manual);
      assert.equal(setPowerState.callCount, 9);
    });

    it("gives a value that is set during a retry every attempt", async function () {
      const { smartPlugs, outputs } = await createStripAsync(ControlMode.automatic);
      await using _smartPlugs = smartPlugs;
      const output = outputs[0]!;
      const value = oppositeOf(output);
      const setPowerState = sinon.stub(output.tplinkPlug!, "setPowerState");
      setPowerState.rejects(new Error("timeout"));
      await setAsync(output, ControlMode.automatic, value);
      setPowerState.resetHistory();
      sinon.useFakeTimers({ now: Date.now() + 5000, toFake: ["Date"] });

      const retry = output.executeStateAsync();
      await setAsync(output, ControlMode.automatic, 100 - value);
      await retry;

      assert.deepEqual(
        setPowerState.args.map(([isOn]) => (isOn ? 100 : 0)),
        [value, 100 - value, 100 - value, 100 - value],
      );
    });

    for (const isAnswered of [true, false]) {
      it(`sends a value that is set while an earlier one is ${isAnswered ? "sent" : "failing"}`, async function () {
        const { smartPlugs, outputs } = await createStripAsync(ControlMode.manual);
        await using _smartPlugs = smartPlugs;
        const output = outputs[0]!;
        const value = oppositeOf(output);
        const setPowerState = sinon.stub(output.tplinkPlug!, "setPowerState");
        setPowerState.callsFake(async (isOn) => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          if (!isAnswered && isOn === (value === 100)) {
            throw new Error("timeout");
          }
          return true;
        });

        const first = setAsync(output, ControlMode.manual, value);
        await new Promise((resolve) => setTimeout(resolve, 5));
        await Promise.all([first, setAsync(output, ControlMode.manual, 100 - value)]);

        assert.equal(setPowerState.lastCall.args[0], value === 0);
        assert.equal(output.state.lastValue, 100 - value);
      });
    }

    it("stops a round at an outlet without an answer, and starts the next one after it", async function () {
      const { smartPlugs, outputs } = await createStripAsync(ControlMode.automatic);
      await using _smartPlugs = smartPlugs;
      const strip = { isSilent: true };
      const { commands, stop } = recordCommands(strip);

      await smartPlugs.updatePowerAsync();
      strip.isSilent = false;
      await smartPlugs.updatePowerAsync();
      stop();

      const pins = outputs.map(({ pin }) => pin);
      assert.deepEqual(
        commands.map(({ childId }) => childId),
        [pins[0], ...pins.slice(1), pins[0]],
      );
    }).timeout(5000);

    it("reads the other outlets when one answers with an error", async function () {
      const { smartPlugs, outputs } = await createStripAsync(ControlMode.automatic);
      await using _smartPlugs = smartPlugs;
      sinon.stub(outputs[0]!.tplinkPlug!.emeter, "getRealtime").rejects(new Error("err_code -1"));

      await smartPlugs.updatePowerAsync();

      assert.isNull(outputs[0]!.power!.watts);
      assert.isTrue(outputs.slice(1).every(({ power }) => power!.watts !== null));
    });

    it("reads one device while another does not answer", async function () {
      const { smartPlugs, outputs } = await createStripAsync(ControlMode.automatic);
      await using _smartPlugs = smartPlugs;
      sinon.stub(outputs[0]!.tplinkPlug!, "host").value("other");
      let finishRead!: (hasAnswer: boolean) => void;
      sinon.stub(outputs[0]!, "readPowerAsync").returns(
        new Promise((resolve) => {
          finishRead = resolve;
        }),
      );

      const update = smartPlugs.updatePowerAsync();
      for (let attempt = 0; outputs[5]!.power!.watts === null && attempt < 100; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }

      assert.isNotNull(outputs[5]!.power!.watts);
      finishRead(false);
      await update;
    });

    it("turns automatic plugs off before disposal finishes", async function () {
      const { smartPlugs, outputs } = await createStripAsync(ControlMode.automatic);
      for (const output of outputs) {
        await setAsync(output, ControlMode.automatic, 100);
      }
      const { commands, stop } = recordCommands();

      await smartPlugs[Symbol.asyncDispose]();
      stop();

      assert.deepEqual(
        commands.map(({ childId }) => childId),
        outputs.map(({ pin }) => pin),
      );
      assert.isTrue(outputs.every(({ tplinkPlug }) => !tplinkPlug!.relayState));
    });
  });

  describe("plugs with a single outlet", function () {
    const logger = winston.createLogger({ silent: true });
    let simulatedPlug: SimulatedDevice;
    let deviceId: string;

    async function startPlugAsync(model: "hs100" | "hs110") {
      simulatedPlug = new SimulatedDevice({ model, address: "127.0.0.2", port: 9999 });
      await simulatedPlug.start();
      const { responseForLog } = simulatedPlug.processTcpMessage(
        JSON.stringify({ system: { get_sysinfo: {} } }),
      );
      deviceId = JSON.parse(String(responseForLog)).system.get_sysinfo.deviceId;
    }

    afterEach(async () => {
      await simulatedPlug.stop();
    });

    async function createSmartPlugsAsync() {
      const smartPlugs = new TPLinkSmartPlugs(
        new MemoryEventBus(logger),
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        5,
        5,
        5,
        logger,
        5000,
        "127.0.0.2",
      );
      for (let attempt = 0; !smartPlugs.getHosts().length && attempt < 100; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return smartPlugs;
    }

    const createOutputAsync = async (smartPlugs: TPLinkSmartPlugs) =>
      (await smartPlugs.createOutputAsync({
        id: 1,
        model: "TPLINK_SMART_PLUG",
        address: "127.0.0.2",
        name: "single",
        pin: deviceId,
        isPwm: false,
        isInvertedPwm: false,
        parentOutputId: null,
      } as OutputConfiguration)) as TPLinkPlug;

    const isRelayOnAsync = async (output: TPLinkPlug) => {
      const { relay_state } = (await output.tplinkPlug!.getSysInfo()) as { relay_state?: number };
      return relay_state === 1;
    };

    const setAsync = (output: TPLinkPlug, controlMode: ControlMode, value: number) =>
      output.setAndExecuteStateAsync({ controlMode, value, logTime: new Date() });

    it("are available under their device id until an output uses them", async function () {
      await startPlugAsync("hs110");
      await using smartPlugs = await createSmartPlugsAsync();

      const [plug, ...others] = await smartPlugs.getAvailableDevices();
      assert.isEmpty(others);
      assert.include(plug!, { externalId: deviceId, address: "127.0.0.2" });

      const output = await createOutputAsync(smartPlugs);
      assert.isEmpty(await smartPlugs.getAvailableDevices("127.0.0.2"));
      assert.lengthOf(await smartPlugs.getAvailableDevices("127.0.0.2", false), 1);

      await smartPlugs.disposeOutputAsync(output);
      assert.lengthOf(await smartPlugs.getAvailableDevices(), 1);
    });

    it("can be switched and metered", async function () {
      await startPlugAsync("hs110");
      await using smartPlugs = await createSmartPlugsAsync();
      const output = await createOutputAsync(smartPlugs);
      await output.updateControlModeAsync(ControlMode.manual);

      await setAsync(output, ControlMode.manual, 100);
      assert.isTrue(await isRelayOnAsync(output));
      await setAsync(output, ControlMode.manual, 0);
      assert.isFalse(await isRelayOnAsync(output));

      await smartPlugs.updatePowerAsync();
      assert.isNotNull(output.power!.watts);
    });

    it("have no power without a meter", async function () {
      await startPlugAsync("hs100");
      await using smartPlugs = await createSmartPlugsAsync();
      const output = await createOutputAsync(smartPlugs);

      await smartPlugs.updatePowerAsync();

      assert.isNull(output.power);
      assert.isFalse(output.isMeterUnknown);
    });

    it("are released while offline, and get their manual value when they return", async function () {
      await startPlugAsync("hs110");
      const discovery = sinon.spy(Client.prototype, "startDiscovery");
      await using smartPlugs = await createSmartPlugsAsync();
      const client = discovery.firstCall.thisValue as Client;
      const output = await createOutputAsync(smartPlugs);
      await output.updateControlModeAsync(ControlMode.manual);
      const plug = output.tplinkPlug!;

      (client as EventEmitter).emit("offline", plug);
      assert.isUndefined(output.tplinkPlug);
      assert.isEmpty(await smartPlugs.getAvailableDevices(undefined, false));
      await setAsync(output, ControlMode.manual, 100);
      assert.equal(output.value, 100);

      (client as EventEmitter).emit("online", plug);
      assert.strictEqual(output.tplinkPlug, plug);
      assert.isTrue(await isRelayOnAsync(output));
    });

    for (const { controlMode, isOnAfter } of [
      { controlMode: ControlMode.automatic, isOnAfter: false },
      { controlMode: ControlMode.manual, isOnAfter: true },
    ]) {
      it(`are left ${isOnAfter ? "on" : "off"} when an ${controlMode} output is disposed of`, async function () {
        await startPlugAsync("hs110");
        await using smartPlugs = await createSmartPlugsAsync();
        const output = await createOutputAsync(smartPlugs);
        await output.updateControlModeAsync(controlMode);
        await setAsync(output, controlMode, 100);

        await smartPlugs.disposeOutputAsync(output);

        assert.equal(await isRelayOnAsync(output), isOnAfter);
      });
    }
  });

  describe("sending a manual value after a power change", function () {
    const logger = winston.createLogger({ silent: true });
    const manualState = (value: number): OutputModeState => ({
      controlMode: ControlMode.manual,
      value,
      logTime: new Date(),
    });

    /** Emits power events when the relay changes, as the library does for its own and external changes. */
    async function createManualPlugAsync(tplinkSmartPlugs: TPLinkSmartPlugs) {
      let isRelayOn = false;
      const output = (await tplinkSmartPlugs.createOutputAsync({
        id: 1,
        model: "TPLINK_SMART_PLUG",
        address: simulatedHS300.address,
        name: "test output 1",
        pin: simulatedHS300.children[0]?.sysinfo.id,
        isPwm: false,
        isInvertedPwm: false,
      } as OutputConfiguration)) as TPLinkPlug;
      for (let attempt = 0; !output.tplinkPlug && attempt < 100; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.exists(output.tplinkPlug);

      const changeRelay = (isOn: boolean) => {
        if (isRelayOn !== isOn) {
          isRelayOn = isOn;
          output.tplinkPlug!.emit(isOn ? "power-on" : "power-off");
        }
      };
      const setPowerState = sinon.stub(Plug.prototype, "setPowerState").callsFake(async (value) => {
        changeRelay(value);
        return true;
      });
      await output.updateControlModeAsync(ControlMode.manual);

      return {
        output,
        sentValues: () => setPowerState.args.map(([value]) => value),
        changeRelayExternallyAsync: async (isOn: boolean) => {
          changeRelay(isOn);
          await new Promise((resolve) => setImmediate(resolve));
        },
      };
    }

    const createSmartPlugs = (outputsRepo: IOutputsRepository = mockOutputsRepo) =>
      new TPLinkSmartPlugs(
        new MemoryEventBus(logger),
        outputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        5,
        5,
        5,
        logger,
        5000,
        "127.0.0.1",
      );

    for (const { value, sent } of [
      { value: 100, sent: [true, true] },
      { value: 0, sent: [true, false, false] },
    ]) {
      it(`sends ${value} again after the plug was switched ${value ? "off" : "on"} externally`, async function () {
        await using tplinkSmartPlugs = createSmartPlugs();
        const { output, sentValues, changeRelayExternallyAsync } =
          await createManualPlugAsync(tplinkSmartPlugs);
        await output.setAndExecuteStateAsync(manualState(100));
        if (value === 0) {
          await output.setAndExecuteStateAsync(manualState(0));
        }

        await changeRelayExternallyAsync(value === 0);
        assert.equal(output.value, value === 0 ? 100 : 0);
        await output.setAndExecuteStateAsync(manualState(value));

        assert.equal(output.value, value);
        assert.deepEqual(sentValues(), sent);
      });
    }

    it("sends nothing when the external change already matches the new value", async function () {
      await using tplinkSmartPlugs = createSmartPlugs();
      const { output, sentValues, changeRelayExternallyAsync } =
        await createManualPlugAsync(tplinkSmartPlugs);

      await changeRelayExternallyAsync(true);
      await output.setAndExecuteStateAsync(manualState(100));

      assert.deepEqual(sentValues(), []);
    });

    it("sends each value once when the power events come from Sproot's own changes", async function () {
      await using tplinkSmartPlugs = createSmartPlugs();
      const { output, sentValues } = await createManualPlugAsync(tplinkSmartPlugs);

      for (const value of [100, 100, 0, 0, 100]) {
        await output.setAndExecuteStateAsync(manualState(value));
        assert.equal(output.value, value);
        assert.equal(output.state.lastValue, value);
      }

      assert.deepEqual(sentValues(), [true, false, true]);
    });

    it("sends the value again when saving the external change failed", async function () {
      const outputsRepo = createMockOutputsRepo();
      await using tplinkSmartPlugs = createSmartPlugs(outputsRepo);
      const { output, sentValues, changeRelayExternallyAsync } =
        await createManualPlugAsync(tplinkSmartPlugs);
      await output.setAndExecuteStateAsync(manualState(100));

      const save = sinon.stub(outputsRepo, "updateLastOutputStateAsync").rejects(new Error("down"));
      await changeRelayExternallyAsync(false);
      save.resolves();
      await output.setAndExecuteStateAsync(manualState(100));

      assert.deepEqual(sentValues(), [true, true]);
    });
  });

  describe("restoring a saved manual value", function () {
    const logger = winston.createLogger({ silent: true });
    let isRelayOn: boolean;
    let setPowerState: sinon.SinonStub;

    beforeEach(() => {
      isRelayOn = false;
      sinon.stub(Plug.prototype, "relayState").get(() => isRelayOn);
      setPowerState = sinon.stub(Plug.prototype, "setPowerState").callsFake(async (value) => {
        isRelayOn = value;
        return true;
      });
    });

    const createSmartPlugs = (controlMode: ControlMode, value: number) => {
      const outputsRepo = createMockOutputsRepo();
      outputsRepo.getLastOutputStateAsync = async () => [
        { controlMode, value, logTime: new Date() } as OutputModeState,
      ];
      return new TPLinkSmartPlugs(
        new MemoryEventBus(logger),
        outputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        5,
        5,
        5,
        logger,
        5000,
        "127.0.0.1",
      );
    };

    const createPlugAsync = async (
      tplinkSmartPlugs: TPLinkSmartPlugs,
      parentOutputId: number | null = null,
    ) =>
      (await tplinkSmartPlugs.createOutputAsync({
        id: 1,
        model: "TPLINK_SMART_PLUG",
        address: simulatedHS300.address,
        name: "test output 1",
        pin: simulatedHS300.children[0]?.sysinfo.id,
        isPwm: false,
        isInvertedPwm: false,
        parentOutputId,
      } as OutputConfiguration)) as TPLinkPlug;

    const waitForDiscoveryAsync = async (tplinkSmartPlugs: TPLinkSmartPlugs): Promise<Plug> => {
      const childId = simulatedHS300.children[0]!.sysinfo.id;
      for (
        let attempt = 0;
        !tplinkSmartPlugs.plugRegistry.get(childId) && attempt < 100;
        attempt++
      ) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await new Promise((resolve) => setImmediate(resolve));
      const plug = tplinkSmartPlugs.plugRegistry.get(childId);
      assert.exists(plug);
      return plug!;
    };

    const sentValues = () => setPowerState.args.map(([value]) => value);

    for (const { controlMode, value, relay, expected } of [
      { controlMode: ControlMode.manual, value: 100, relay: false, expected: [true] },
      { controlMode: ControlMode.manual, value: 0, relay: true, expected: [false] },
      { controlMode: ControlMode.manual, value: 100, relay: true, expected: [] },
      { controlMode: ControlMode.automatic, value: 100, relay: false, expected: [] },
    ]) {
      it(`sends [${expected}] when a plug that is ${relay ? "on" : "off"} is found and ${controlMode} ${value} was saved`, async function () {
        isRelayOn = relay;
        await using tplinkSmartPlugs = createSmartPlugs(controlMode, value);
        const output = await createPlugAsync(tplinkSmartPlugs);
        assert.isUndefined(output.tplinkPlug);

        await waitForDiscoveryAsync(tplinkSmartPlugs);

        assert.deepEqual(sentValues(), expected);
      });
    }

    it("sends it when the plug was found before the output was created", async function () {
      await using tplinkSmartPlugs = createSmartPlugs(ControlMode.manual, 100);
      await waitForDiscoveryAsync(tplinkSmartPlugs);

      await createPlugAsync(tplinkSmartPlugs);

      assert.deepEqual(sentValues(), [true]);
    });

    it("can turn off a plug that already matched", async function () {
      isRelayOn = true;
      await using tplinkSmartPlugs = createSmartPlugs(ControlMode.manual, 100);
      const output = await createPlugAsync(tplinkSmartPlugs);
      await waitForDiscoveryAsync(tplinkSmartPlugs);

      await output.setAndExecuteStateAsync({
        controlMode: ControlMode.manual,
        value: 0,
        logTime: new Date(),
      });

      assert.deepEqual(sentValues(), [false]);
    });

    it("sends it when a plug returns in another state", async function () {
      await using tplinkSmartPlugs = createSmartPlugs(ControlMode.manual, 100);
      await createPlugAsync(tplinkSmartPlugs);
      const plug = await waitForDiscoveryAsync(tplinkSmartPlugs);
      setPowerState.resetHistory();

      tplinkSmartPlugs.plugRegistry.unregister(plug.childId!);
      isRelayOn = false;
      tplinkSmartPlugs.plugRegistry.register(plug);
      await new Promise((resolve) => setImmediate(resolve));

      assert.deepEqual(sentValues(), [true]);
    });

    for (const { controlMode, value, expected } of [
      { controlMode: ControlMode.manual, value: 0, expected: [false] },
      { controlMode: ControlMode.automatic, value: 0, expected: [] },
    ]) {
      it(`waits for the group's ${controlMode} state when the output is in a group`, async function () {
        isRelayOn = controlMode === ControlMode.manual;
        await using tplinkSmartPlugs = createSmartPlugs(ControlMode.manual, 100);
        const output = await createPlugAsync(tplinkSmartPlugs, 2);
        await waitForDiscoveryAsync(tplinkSmartPlugs);
        assert.deepEqual(sentValues(), []);

        await output.setStateAsync({ controlMode, value, logTime: new Date() });
        await output.updateControlModeAsync(controlMode);

        assert.deepEqual(sentValues(), expected);
      });
    }
  });

  describe("power", function () {
    const logger = winston.createLogger({ silent: true });

    async function createPlugAsync(tplinkSmartPlugs: TPLinkSmartPlugs): Promise<TPLinkPlug> {
      const output = (await tplinkSmartPlugs.createOutputAsync({
        id: 1,
        model: "TPLINK_SMART_PLUG",
        address: simulatedHS300.address,
        name: "test output 1",
        pin: simulatedHS300.children[0]?.sysinfo.id,
        isPwm: false,
        isInvertedPwm: false,
      } as OutputConfiguration)) as TPLinkPlug;
      for (let attempt = 0; !output.tplinkPlug && attempt < 100; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.exists(output.tplinkPlug);
      return output;
    }

    const createSmartPlugs = () =>
      new TPLinkSmartPlugs(
        new MemoryEventBus(logger),
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        5,
        5,
        5,
        logger,
        5000,
        "127.0.0.1",
      );

    it("reads the outlet's meter and includes it in the output's data", async function () {
      await using tplinkSmartPlugs = createSmartPlugs();
      const output = await createPlugAsync(tplinkSmartPlugs);
      assert.deepEqual(output.outputData.power, {
        watts: null,
        volts: null,
        amps: null,
        isPartial: false,
        logTime: null,
      });

      await output.readPowerAsync();

      const { current_ma, power_mw, voltage_mv } = output.tplinkPlug!.emeter.realtime;
      const power = output.outputData.power!;
      assert.isNumber(power_mw);
      assert.equal(power.watts, power_mw! / 1000);
      assert.equal(power.volts, voltage_mv! / 1000);
      assert.equal(power.amps, current_ma! / 1000);
      assert.instanceOf(power.logTime, Date);
    });

    describe("latest watts", function () {
      const setManualAsync = (output: TPLinkPlug, value: number) =>
        output.setAndExecuteStateAsync({
          controlMode: ControlMode.manual,
          value,
          logTime: new Date(),
        });
      /** Readings and switches that share a millisecond cannot be told apart. */
      const nextMillisecondAsync = () => new Promise((resolve) => setTimeout(resolve, 2));

      async function createManualPlugAsync(tplinkSmartPlugs: TPLinkSmartPlugs) {
        const output = await createPlugAsync(tplinkSmartPlugs);
        const setPowerState = sinon.stub(output.tplinkPlug!, "setPowerState").resolves(true);
        await output.updateControlModeAsync(ControlMode.manual);
        await setManualAsync(output, 100);
        await nextMillisecondAsync();
        await output.readPowerAsync();
        assert.isTrue(output.latestWatts!.isSettled);
        await nextMillisecondAsync();
        return { output, setPowerState };
      }

      it("are not settled from a switch until the next reading", async function () {
        await using tplinkSmartPlugs = createSmartPlugs();
        const { output } = await createManualPlugAsync(tplinkSmartPlugs);

        await setManualAsync(output, 0);
        assert.isFalse(output.latestWatts!.isSettled);

        await nextMillisecondAsync();
        await output.readPowerAsync();
        assert.isTrue(output.latestWatts!.isSettled);
      });

      it("stay settled when the same value is sent again", async function () {
        await using tplinkSmartPlugs = createSmartPlugs();
        const { output } = await createManualPlugAsync(tplinkSmartPlugs);

        await output.executeStateAsync(true);

        assert.isTrue(output.latestWatts!.isSettled);
      });

      it("are not settled by a reading while a switch is on its way", async function () {
        await using tplinkSmartPlugs = createSmartPlugs();
        const { output, setPowerState } = await createManualPlugAsync(tplinkSmartPlugs);
        let finishSwitch = (_isSuccessful: true) => {};
        setPowerState.returns(new Promise((resolve) => (finishSwitch = resolve)));

        const switching = setManualAsync(output, 0);
        await nextMillisecondAsync();
        await output.readPowerAsync();
        assert.isFalse(output.latestWatts!.isSettled);

        await nextMillisecondAsync();
        finishSwitch(true);
        await switching;
        assert.isFalse(output.latestWatts!.isSettled);
      });

      it("are not settled while it is unknown whether a switch worked", async function () {
        await using tplinkSmartPlugs = createSmartPlugs();
        const { output, setPowerState } = await createManualPlugAsync(tplinkSmartPlugs);
        setPowerState.rejects(new Error("timeout"));

        await setManualAsync(output, 0);
        await nextMillisecondAsync();
        await output.readPowerAsync();

        assert.isFalse(output.latestWatts!.isSettled);
      });

      it("settle after a failed switch once the device reports its state", async function () {
        await using tplinkSmartPlugs = createSmartPlugs();
        const { output, setPowerState } = await createManualPlugAsync(tplinkSmartPlugs);
        setPowerState.rejects(new Error("timeout"));
        await setManualAsync(output, 0);

        output.tplinkPlug!.emit("power-update", true);
        assert.isFalse(output.latestWatts!.isSettled);
        await nextMillisecondAsync();
        await output.readPowerAsync();
        assert.isTrue(output.latestWatts!.isSettled);
        assert.equal(output.value, 0);
        assert.isNull(output.state.lastValue);

        await output.executeStateAsync();
        assert.isTrue(output.latestWatts!.isSettled, "another failure changes nothing");

        await nextMillisecondAsync();
        setPowerState.resolves(true);
        await output.executeStateAsync();
        assert.isFalse(output.latestWatts!.isSettled, "the switch worked after all");
      });

      it("stay settled when the device repeats its state", async function () {
        await using tplinkSmartPlugs = createSmartPlugs();
        const { output } = await createManualPlugAsync(tplinkSmartPlugs);

        output.tplinkPlug!.emit("power-update", true);

        assert.isTrue(output.latestWatts!.isSettled);
      });

      it("are not settled after an external switch until the next reading", async function () {
        await using tplinkSmartPlugs = createSmartPlugs();
        const { output } = await createManualPlugAsync(tplinkSmartPlugs);

        output.tplinkPlug!.emit("power-off");
        await nextMillisecondAsync();
        assert.equal(output.value, 0);
        assert.isFalse(output.latestWatts!.isSettled);

        await output.readPowerAsync();
        assert.isTrue(output.latestWatts!.isSettled);
      });
    });

    it("keeps the last reading when a read fails, and leaves the read out of the minute", async function () {
      await using tplinkSmartPlugs = createSmartPlugs();
      const output = await createPlugAsync(tplinkSmartPlugs);
      await output.readPowerAsync();
      const reading = output.power;
      output.closePowerMinute();
      assert.equal(output.minutePower.watts, reading!.watts);
      sinon.stub(output.tplinkPlug!.emeter, "getRealtime").rejects(new Error("timeout"));

      await output.readPowerAsync();
      output.closePowerMinute();

      assert.deepEqual(output.power, reading);
      assert.deepEqual(output.minutePower, { watts: null, volts: null, amps: null });
    });

    it("logs once when a plug stops answering and once when it answers again", async function () {
      await using tplinkSmartPlugs = createSmartPlugs();
      const output = await createPlugAsync(tplinkSmartPlugs);
      const warn = sinon.stub(logger, "warn");
      const info = sinon.stub(logger, "info");
      const getRealtime = sinon.stub(output.tplinkPlug!.emeter, "getRealtime");
      getRealtime.rejects(new Error("timeout"));

      await output.readPowerAsync();
      await output.readPowerAsync();
      await output.readPowerAsync();
      sinon.assert.calledOnce(warn);
      sinon.assert.notCalled(info);

      getRealtime.restore();
      await output.readPowerAsync();
      await output.readPowerAsync();

      sinon.assert.calledOnce(warn);
      sinon.assert.calledOnceWithMatch(info, sinon.match("after 3 failed"));
    });

    it("counts a response without any value as a failed read", async function () {
      await using tplinkSmartPlugs = createSmartPlugs();
      const output = await createPlugAsync(tplinkSmartPlugs);
      sinon.stub(output.tplinkPlug!.emeter, "getRealtime").resolves({});
      sinon.stub(output.tplinkPlug!.emeter, "realtime").get(() => ({}));
      const warn = sinon.stub(logger, "warn");

      await output.readPowerAsync();

      sinon.assert.calledOnce(warn);
      assert.isNull(output.power!.watts);
    });

    it("has no power and is not read when the plug has no meter", async function () {
      await using tplinkSmartPlugs = createSmartPlugs();
      const output = await createPlugAsync(tplinkSmartPlugs);
      const plug = output.tplinkPlug!;
      sinon.stub(plug, "supportsEmeter").get(() => false);
      const getRealtime = sinon.stub(plug.emeter, "getRealtime");
      tplinkSmartPlugs.plugRegistry.unregister(plug.childId!);
      tplinkSmartPlugs.plugRegistry.register(plug);

      await output.readPowerAsync();

      assert.isNull(output.power);
      sinon.assert.notCalled(getRealtime);
    });

    const createMissingPlugAsync = async (tplinkSmartPlugs: TPLinkSmartPlugs) =>
      (await tplinkSmartPlugs.createOutputAsync({
        id: 2,
        model: "TPLINK_SMART_PLUG",
        address: simulatedHS300.address,
        name: "missing",
        pin: "missing",
        isPwm: false,
        isInvertedPwm: false,
      } as OutputConfiguration)) as TPLinkPlug;

    it("does not know whether a plug without power history has a meter until it is found", async function () {
      await using tplinkSmartPlugs = createSmartPlugs();
      const missing = await createMissingPlugAsync(tplinkSmartPlugs);
      const found = await createPlugAsync(tplinkSmartPlugs);

      assert.isTrue(missing.isMeterUnknown);
      assert.isFalse(found.isMeterUnknown);
    });

    it("counts a plug with power history as metered before it is found", async function () {
      const hasPowerHistory = sinon.stub(mockOutputsRepo, "hasPowerHistoryAsync").resolves(true);
      await using tplinkSmartPlugs = createSmartPlugs();
      const missing = await createMissingPlugAsync(tplinkSmartPlugs);

      sinon.assert.calledOnceWithExactly(hasPowerHistory, 2);
      assert.isFalse(missing.isMeterUnknown);
      assert.isNotNull(missing.power);
      assert.isNull(missing.power!.watts);
    });

    it("goes by the plug instead of its power history once it is found", async function () {
      sinon.stub(mockOutputsRepo, "hasPowerHistoryAsync").resolves(true);
      await using tplinkSmartPlugs = createSmartPlugs();
      const output = await createMissingPlugAsync(tplinkSmartPlugs);
      const plug = {
        childId: "missing",
        supportsEmeter: false,
        on: sinon.stub(),
        off: sinon.stub(),
        setPowerState: sinon.stub().resolves(true),
      } as unknown as Plug;

      tplinkSmartPlugs.plugRegistry.register(plug);

      assert.isNull(output.power);
      assert.isFalse(output.isMeterUnknown);
    });

    it("still creates the output when its power history cannot be read", async function () {
      sinon.stub(mockOutputsRepo, "hasPowerHistoryAsync").rejects(new Error("no database"));
      const logError = sinon.stub(logger, "error");
      await using tplinkSmartPlugs = createSmartPlugs();
      const missing = await createMissingPlugAsync(tplinkSmartPlugs);

      assert.isTrue(missing.isMeterUnknown);
      sinon.assert.calledWithMatch(logError, sinon.match("recorded power"));
    });

    it("still counts as metered, and is not read, while the plug is offline", async function () {
      await using tplinkSmartPlugs = createSmartPlugs();
      const output = await createPlugAsync(tplinkSmartPlugs);
      const plug = output.tplinkPlug!;
      const getRealtime = sinon.stub(plug.emeter, "getRealtime");
      tplinkSmartPlugs.plugRegistry.unregister(plug.childId!);

      await output.readPowerAsync();

      assert.isNotNull(output.power);
      assert.isNull(output.power!.watts);
      assert.isFalse(output.isMeterUnknown);
      sinon.assert.notCalled(getRealtime);
    });
  });
});
