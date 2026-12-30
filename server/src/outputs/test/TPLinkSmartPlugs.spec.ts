import { ControlMode } from "@sproot/common/outputs/IOutputBase";
import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { DeviceDataQueryRow } from "@sproot/common/api/v2/QueryTypes";
import { TPLinkSmartPlugs, TPLinkPlug } from "../TPLinkSmartPlugs";
import { SDBOutput } from "@sproot/common/database/SDBOutput";
import { SDBOutputState } from "@sproot/common/database/SDBOutputState";
import { SDBOutputAction } from "@sproot/common/database/SDBOutputAction";
import { Device as SimulatedDevice, UdpServer } from "tplink-smarthome-simulator";
import { Plug } from "tplink-smarthome-api";

import chai, { assert } from "chai";
import chaiAsPromised from "chai-as-promised";
chai.use(chaiAsPromised);
import * as sinon from "sinon";
import winston from "winston";
import { OutputBase } from "../base/OutputBase";
import { toDbDate } from "../../utils/dateUtils";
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
    } as SDBOutput);
    const output2 = await tplinkSmartPlugs.createOutputAsync({
      id: 2,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 2",
      pin: simulatedHS300.children[1]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as SDBOutput);
    const output3 = await tplinkSmartPlugs.createOutputAsync({
      id: 3,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 3",
      pin: simulatedHS300.children[2]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as SDBOutput);
    const output4 = await tplinkSmartPlugs.createOutputAsync({
      id: 4,
      model: "TPLINK_SMART_PLUG",
      address: simulatedHS300.address,
      name: "test output 4",
      pin: simulatedHS300.children[3]?.sysinfo.id,
      isPwm: false,
      isInvertedPwm: false,
    } as SDBOutput);

    assert.equal(Object.keys(tplinkSmartPlugs.outputs).length, 4);
    assert.exists(tplinkSmartPlugs.outputs["4"]);
    assert.equal(tplinkSmartPlugs.usedPins["127.0.0.1"]!.length, 4);
    assert.exists(tplinkSmartPlugs.boardRecord["127.0.0.1"]);

    tplinkSmartPlugs.outputs["1"]?.state.updateControlMode(ControlMode.manual);
    tplinkSmartPlugs.outputs["2"]?.state.updateControlMode(ControlMode.manual);
    await tplinkSmartPlugs.outputs["2"]?.setAndExecuteStateAsync({
      value: 0,
      controlMode: ControlMode.manual,
      logTime: toDbDate(),
    } as SDBOutputState);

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
    } as SDBOutput);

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
    } as SDBOutput);
    await Promise.allSettled([
      tplinkSmartPlugs.createOutputAsync({
        id: 1,
        model: "TPLINK_SMART_PLUG",
        address: simulatedHS300.address,
        name: "test output 1",
        pin: simulatedHS300.children[0]?.sysinfo.id,
        isPwm: false,
        isInvertedPwm: false,
      } as SDBOutput),
      tplinkSmartPlugs.createOutputAsync({
        id: 1,
        model: "TPLINK_SMART_PLUG",
        address: simulatedHS300.address,
        name: "test output 1",
        pin: simulatedHS300.children[0]?.sysinfo.id,
        isPwm: false,
        isInvertedPwm: false,
      } as SDBOutput),
      tplinkSmartPlugs.createOutputAsync({
        id: 1,
        model: "TPLINK_SMART_PLUG",
        address: simulatedHS300.address,
        name: "test output 1",
        pin: simulatedHS300.children[0]?.sysinfo.id,
        isPwm: false,
        isInvertedPwm: false,
      } as SDBOutput),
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
    } as SDBOutput);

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
    } as SDBOutput);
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
    } as SDBOutput);

    // The client takes a moment to find the plug. The output then picks it up from the registry's
    // events.
    await new Promise((resolve) => setTimeout(resolve, 200));

    //Automatic High
    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.automatic,
      logTime: new Date().toISOString(),
    } as SDBOutputState);
    await waitForCallCountAsync(1);
    assert.equal(tplinkSmartPlugs.outputs["1"]?.state.automatic.value, 100);
    assert.equal(setStatePowerStub.getCall(0).args[0], true);
    assert.equal(setStatePowerStub.callCount, 1);

    //Automatic Low
    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: 0,
      controlMode: ControlMode.automatic,
      logTime: new Date().toISOString(),
    } as SDBOutputState);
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
      logTime: new Date().toISOString(),
    } as SDBOutputState);
    await waitForCallCountAsync(3);
    assert.equal(tplinkSmartPlugs.outputs["1"]?.state.manual.value, 100);
    assert.equal(setStatePowerStub.callCount, 3);
    assert.equal(setStatePowerStub.getCall(2).args[0], true);

    //Automatic Low (+1 execution call, switching back to automatic mode (low -> high))
    await tplinkSmartPlugs.updateControlModeAsync("1", ControlMode.automatic);
    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: 0,
      controlMode: ControlMode.automatic,
      logTime: new Date().toISOString(),
    } as SDBOutputState);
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
    } as SDBOutput);

    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.automatic,
    } as SDBOutputState);
    assert.equal(tplinkSmartPlugs.outputs["1"]?.state.automatic.value, 100);
    assert.equal(setStatePowerStub.callCount, 5);
    assert.equal(setStatePowerStub.getCall(4).args[0], false);

    //PWM error handling
    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: -1,
      controlMode: ControlMode.automatic,
    } as SDBOutputState);
    assert.equal(tplinkSmartPlugs.outputs["1"]?.state.automatic.value, 0);
    assert.equal(setStatePowerStub.callCount, 6);

    await tplinkSmartPlugs.setAndExecuteStateAsync("1", {
      value: 101,
      controlMode: ControlMode.automatic,
    } as SDBOutputState);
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
    } as SDBOutput);

    //Execute non-pwm output (not 0 or 100, but should get normalized to "100" since its not 0)
    await tplinkSmartPlugs.setAndExecuteStateAsync("2", {
      value: 75,
      controlMode: ControlMode.automatic,
    } as SDBOutputState);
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
    } as SDBOutput);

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
    } as SDBOutputState);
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
    } as SDBOutputState);

    const callCountBeforeRedundantOff = setStatePowerStub.callCount;
    await plug!.setAndExecuteStateAsync({
      controlMode: ControlMode.automatic,
      value: 0,
    } as SDBOutputState);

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
    ] as SDBOutputAction[]);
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
    } as SDBOutput);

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

  describe("sending a manual value after a power change", function () {
    const logger = winston.createLogger({ silent: true });
    const manualState = (value: number): SDBOutputState => ({
      controlMode: ControlMode.manual,
      value,
      logTime: toDbDate(),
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
      } as SDBOutput)) as TPLinkPlug;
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
        { controlMode, value, logTime: "" } as SDBOutputState,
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
      } as SDBOutput)) as TPLinkPlug;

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
        logTime: toDbDate(),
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

        await output.setStateAsync({ controlMode, value, logTime: toDbDate() });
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
      } as SDBOutput)) as TPLinkPlug;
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

      await output.updatePowerAsync();

      const { current_ma, power_mw, voltage_mv } = output.tplinkPlug!.emeter.realtime;
      const power = output.outputData.power!;
      assert.isNumber(power_mw);
      assert.equal(power.watts, power_mw! / 1000);
      assert.equal(power.volts, voltage_mv! / 1000);
      assert.equal(power.amps, current_ma! / 1000);
      assert.isFalse(Number.isNaN(Date.parse(power.logTime!)));
    });

    it("keeps the last reading when a read fails, and leaves the read out of the minute", async function () {
      await using tplinkSmartPlugs = createSmartPlugs();
      const output = await createPlugAsync(tplinkSmartPlugs);
      await output.updatePowerAsync();
      const reading = output.power;
      output.closePowerMinute();
      assert.equal(output.minutePower.watts, reading!.watts);
      sinon.stub(output.tplinkPlug!.emeter, "getRealtime").rejects(new Error("timeout"));

      await output.updatePowerAsync();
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

      await output.updatePowerAsync();
      await output.updatePowerAsync();
      await output.updatePowerAsync();
      sinon.assert.calledOnce(warn);
      sinon.assert.notCalled(info);

      getRealtime.restore();
      await output.updatePowerAsync();
      await output.updatePowerAsync();

      sinon.assert.calledOnce(warn);
      sinon.assert.calledOnceWithMatch(info, sinon.match("after 3 failed"));
    });

    it("counts a response without any value as a failed read", async function () {
      await using tplinkSmartPlugs = createSmartPlugs();
      const output = await createPlugAsync(tplinkSmartPlugs);
      sinon.stub(output.tplinkPlug!.emeter, "getRealtime").resolves({});
      sinon.stub(output.tplinkPlug!.emeter, "realtime").get(() => ({}));
      const warn = sinon.stub(logger, "warn");

      await output.updatePowerAsync();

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

      await output.updatePowerAsync();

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
      } as SDBOutput)) as TPLinkPlug;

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
        removeAllListeners: sinon.stub(),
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

      await output.updatePowerAsync();

      assert.isNotNull(output.power);
      assert.isNull(output.power!.watts);
      assert.isFalse(output.isMeterUnknown);
      sinon.assert.notCalled(getRealtime);
    });
  });
});
