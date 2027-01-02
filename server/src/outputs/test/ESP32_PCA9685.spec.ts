import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { DeviceDataQueryRow } from "@sproot/common/api/v2/QueryTypes";
import { ESP32_PCA9685, ESP32_PCA9685Output } from "../ESP32_PCA9685";
import { OutputConfiguration } from "../OutputConfiguration";
import { OutputBase } from "../base/OutputBase";
import { Models } from "@sproot/common/outputs/Models";
import { ControlMode } from "../base/IOutputBase";
import { OutputModeState } from "../OutputModeState";

import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { ESP32ConnectionRegistry } from "../../esp32/ESP32ConnectionRegistry";
import { ESP32RequestError } from "../../esp32/ESP32Connection";
import { MemoryEventBus } from "../../eventbus/MemoryEventBus";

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

describe("ESP32_PCA9685.ts tests", function () {
  this.beforeEach(() => {
    sinon.stub(mockSubcontrollersRepo, "getAllAsync").resolves([
      {
        id: 1,
        type: "ESP32",
        hostName: "sproot-device.local",
        name: "PCA9685 Controller",
        deviceKey: null,
        pendingDeviceKey: null,
        hotspotPassword: null,
        pendingHotspotPassword: null,
      },
    ]);
  });
  this.afterEach(() => {
    sinon.restore();
  });

  it("should create and delete PCA9685 outputs", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    esp32Connections.requestAsync.resolves({ address: "0x40", pin: 0, value: 0 });

    sinon
      .stub(winston, "createLogger")
      .callsFake(() => ({ info: () => {}, error: () => {} }) as unknown as winston.Logger);
    const logger = winston.createLogger();
    const eventBus = new MemoryEventBus(logger);

    const pca9685 = new ESP32_PCA9685(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      esp32Connections,
      5,
      5,
      5,
      undefined,
      logger,
    );
    // disposing with nothing shouldn't cause issues
    await pca9685.disposeOutputAsync({} as OutputBase);

    // Missing a subcontrollerID
    await pca9685.createOutputAsync({
      id: 1,
      model: Models.ESP32_PCA9685,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const output2 = await pca9685.createOutputAsync({
      id: 2,
      model: Models.ESP32_PCA9685,
      subcontrollerId: 1,
      address: "0x40",
      name: "test output 2",
      pin: "1",
      isPwm: false,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const output3 = await pca9685.createOutputAsync({
      id: 3,
      model: Models.ESP32_PCA9685,
      subcontrollerId: 1,
      address: "0x40",
      name: "test output 3",
      pin: "2",
      isPwm: true,
      isInvertedPwm: true,
    } as OutputConfiguration);
    const output4 = await pca9685.createOutputAsync({
      id: 4,
      model: Models.ESP32_PCA9685,
      subcontrollerId: 1,
      address: "0x40",
      name: "test output 4",
      pin: "3",
      isPwm: false,
      isInvertedPwm: true,
    } as OutputConfiguration);
    assert.equal(Object.keys(pca9685.outputs).length, 3);
    assert.exists(pca9685.outputs["4"]);
    assert.equal((pca9685.usedPins["1"] as Record<string, string[]>)["0x40"]!.length, 3);

    // Dispose 1 output
    await pca9685.disposeOutputAsync(output4!);
    assert.equal(Object.keys(pca9685.outputs).length, 2);
    assert.equal((pca9685.usedPins["1"] as Record<string, string[]>)["0x40"]!.length, 2);
    assert.isUndefined(pca9685.outputs["4"]);

    const filteredDevices = await pca9685.getAvailableDevices("0x40", true, 1);
    assert.deepEqual(filteredDevices[0]?.pins, [
      "0",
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

    const unfilteredDevices = await pca9685.getAvailableDevices("0x40", false, 1);
    assert.lengthOf(unfilteredDevices[0]?.pins ?? [], 16);

    // disposing with a non existent pin should also not cause issues
    await pca9685.disposeOutputAsync({ pin: "3", address: "0x40" } as OutputBase);

    // Dispose the rest
    await pca9685.disposeOutputAsync(output2!);
    await pca9685.disposeOutputAsync(output3!);
    assert.equal(Object.keys(pca9685.outputs).length, 0);
    assert.isEmpty((pca9685.usedPins["1"] as Record<string, string[]>)["0x40"]);
    assert.isTrue(
      esp32Connections.requestAsync.calledWith(1, "pca9685Write", {
        address: "0x40",
        pin: 3,
        value: 0,
      }),
    );
  });

  it("should return output data (no functions)", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    sinon
      .stub(winston, "createLogger")
      .callsFake(() => ({ info: () => {}, error: () => {} }) as unknown as winston.Logger);
    const logger = winston.createLogger();
    const eventBus = new MemoryEventBus(logger);

    const pca9685 = new ESP32_PCA9685(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      esp32Connections,
      5,
      5,
      5,
      undefined,
      logger,
    );
    await pca9685.createOutputAsync({
      id: 1,
      model: Models.ESP32_PCA9685,
      subcontrollerId: 1,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);
    const outputData = pca9685.outputData;

    assert.equal(outputData["1"]!["name"], "test output 1");
    assert.equal(outputData["1"]!["subcontrollerId"], 1);
    assert.equal(outputData["1"]!["pin"], "0");
    assert.equal(outputData["1"]!["isPwm"], true);
    assert.equal(outputData["1"]!["isInvertedPwm"], false);
    assert.exists(pca9685.outputs["1"]!["outputsRepository"]);
  });

  it("should update and apply states with respect to control mode", async function () {
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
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
    const eventBus = new MemoryEventBus(logger);

    esp32Connections.requestAsync.resolves({ address: "0x40", pin: 0, value: 0 });
    const callCount = () => esp32Connections.requestAsync.callCount;
    const sentValue = () =>
      (esp32Connections.requestAsync.lastCall.args[2] as { value: number }).value;

    const pca9685 = new ESP32_PCA9685(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      esp32Connections,
      5,
      5,
      5,
      undefined,
      logger,
    );
    await pca9685.createOutputAsync({
      id: 1,
      model: Models.PCA9685,
      subcontrollerId: 1,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);

    //Automatic High
    await pca9685.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.automatic,
      logTime: new Date(),
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.automatic.value, 100);
    assert.equal(callCount(), 1);
    assert.equal(sentValue(), 100);

    //Automatic Low
    await pca9685.setAndExecuteStateAsync("1", {
      value: 0,
      controlMode: ControlMode.automatic,
      logTime: new Date(),
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.automatic.value, 0);
    assert.equal(callCount(), 2);
    assert.equal(sentValue(), 0);

    //Swap to Manual (+0 execution call, manual is also low)
    await pca9685.updateControlModeAsync("1", ControlMode.manual);
    assert.equal(callCount(), 2);

    //Manual High
    await pca9685.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.manual,
      logTime: new Date(),
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.manual.value, 100);
    assert.equal(callCount(), 3);
    assert.equal(sentValue(), 100);

    //Automatic Low (+1 execution call, switching back to automatic mode (high -> low))
    await pca9685.updateControlModeAsync("1", ControlMode.automatic);
    assert.equal(callCount(), 4);
    assert.equal(sentValue(), 0);

    //Automatic Low (+0 execution call, switching back to automatic mode (low -> low))
    await pca9685.updateControlModeAsync("1", ControlMode.automatic);
    assert.equal(callCount(), 4);

    //Inverted PWM Execution
    await pca9685.createOutputAsync({
      id: 1,
      model: Models.PCA9685,
      subcontrollerId: 1,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: true,
    } as OutputConfiguration);

    await pca9685.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.automatic.value, 100);
    assert.equal(callCount(), 5);
    assert.equal(sentValue(), 0);

    //PWM error handling
    await pca9685.setAndExecuteStateAsync("1", {
      value: -1,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.automatic.value, 0);
    assert.equal(callCount(), 6);

    await pca9685.setAndExecuteStateAsync("1", {
      value: 101,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(pca9685.outputs["1"]?.state.automatic.value, 100);
    assert.equal(callCount(), 7);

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

    //Execute non-pwm output (not 0 or 100)
    await pca9685.setAndExecuteStateAsync("2", {
      value: 75,
      controlMode: ControlMode.automatic,
    } as OutputModeState);
    assert.equal(callCount(), 7);
  });

  it("should send every channel's state again after a new handshake", async function () {
    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: () => {},
          error: () => {},
          warn: () => {},
          verbose: () => {},
          debug: () => {},
        }) as unknown as winston.Logger,
    );
    const logger = winston.createLogger();
    const eventBus = new MemoryEventBus(logger);
    const esp32Connections = new ESP32ConnectionRegistry(
      mockSubcontrollersRepo,
      () => null,
      logger,
    );
    const requestStub = sinon
      .stub(esp32Connections, "requestAsync")
      .resolves({ address: "0x40", pin: 4, value: 100 });

    const pca9685 = new ESP32_PCA9685(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      esp32Connections,
      5,
      5,
      5,
      undefined,
      logger,
    );
    await pca9685.createOutputAsync({
      id: 1,
      model: Models.ESP32_PCA9685,
      subcontrollerId: 1,
      address: "0x40",
      name: "test output 1",
      pin: "4",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);
    await pca9685.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.automatic,
      logTime: new Date(),
    } as OutputModeState);
    requestStub.resetHistory();

    esp32Connections.emit("established", 2);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(requestStub.args, [[2, "pca9685FailsafeClear", {}]]);
    requestStub.resetHistory();

    esp32Connections.emit("established", 1);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(requestStub.args, [
      [1, "pca9685FailsafeClear", {}],
      [1, "pca9685Failsafe", { address: "0x40", pin: 4, value: 0 }],
      [1, "pca9685Write", { address: "0x40", pin: 4, value: 100 }],
    ]);

    requestStub.resetHistory();
    await pca9685[Symbol.asyncDispose]();
    assert.equal(esp32Connections.listenerCount("established"), 0);
    assert.equal(esp32Connections.listenerCount("event"), 0);
    assert.deepEqual(requestStub.args, [
      [1, "pca9685Write", { address: "0x40", pin: 4, value: 0 }],
      [1, "pca9685Failsafe", { address: "0x40", pin: 4, value: null }],
    ]);
  });

  it("should log and carry on when turning an output off fails while disposing", async function () {
    const warnSpy = sinon.spy();
    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: () => {},
          error: () => {},
          warn: warnSpy,
          verbose: () => {},
          debug: () => {},
        }) as unknown as winston.Logger,
    );
    const logger = winston.createLogger();
    const eventBus = new MemoryEventBus(logger);
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
    esp32Connections.requestAsync.rejects(
      new ESP32RequestError("not_connected", "sproot-device.local is not connected"),
    );

    const pca9685 = new ESP32_PCA9685(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      esp32Connections,
      5,
      5,
      5,
      undefined,
      logger,
    );
    const output = await pca9685.createOutputAsync({
      id: 1,
      model: Models.ESP32_PCA9685,
      subcontrollerId: 1,
      address: "0x40",
      name: "test output 1",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);

    await pca9685.disposeOutputAsync(output!);
    assert.isTrue(warnSpy.calledOnce);
    assert.isUndefined(pca9685.outputs["1"]);
  });

  it("should refuse a pin outside 0 to 15 without sending a request", async function () {
    const errorSpy = sinon.spy();
    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: () => {},
          error: errorSpy,
          warn: () => {},
          verbose: () => {},
          debug: () => {},
        }) as unknown as winston.Logger,
    );
    const logger = winston.createLogger();
    const eventBus = new MemoryEventBus(logger);
    const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);

    const pca9685 = new ESP32_PCA9685(
      eventBus,
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      esp32Connections,
      5,
      5,
      5,
      undefined,
      logger,
    );
    await pca9685.createOutputAsync({
      id: 1,
      model: Models.ESP32_PCA9685,
      subcontrollerId: 1,
      address: "0x40",
      name: "test output 1",
      pin: "16",
      isPwm: true,
      isInvertedPwm: false,
    } as OutputConfiguration);
    await pca9685.setAndExecuteStateAsync("1", {
      value: 100,
      controlMode: ControlMode.automatic,
      logTime: new Date(),
    } as OutputModeState);

    assert.isTrue(esp32Connections.requestAsync.notCalled);
  });

  describe("resync and failsafe", function () {
    const connected = { state: "connected", since: new Date().toISOString() } as const;
    const unreachable = { state: "unreachable", since: new Date().toISOString() } as const;
    const flush = () => new Promise((resolve) => setImmediate(resolve));

    async function setupAsync(output: Partial<OutputConfiguration> = {}) {
      const logger = {
        info: sinon.spy(),
        error: sinon.spy(),
        warn: sinon.spy(),
        verbose: sinon.spy(),
        debug: sinon.spy(),
      };
      const esp32Connections = new ESP32ConnectionRegistry(
        mockSubcontrollersRepo,
        () => null,
        logger as unknown as winston.Logger,
      );
      const requestStub = sinon.stub(esp32Connections, "requestAsync").resolves({});
      const statusStub = sinon.stub(esp32Connections, "statusOf").returns(unreachable);
      const pca9685 = new ESP32_PCA9685(
        new MemoryEventBus(logger as unknown as winston.Logger),
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        esp32Connections,
        5,
        5,
        5,
        undefined,
        logger as unknown as winston.Logger,
      );
      const created = (await pca9685.createOutputAsync({
        id: 1,
        model: Models.ESP32_PCA9685,
        subcontrollerId: 1,
        address: "0x40",
        name: "test output 1",
        pin: "4",
        isPwm: true,
        isInvertedPwm: false,
        failsafeValue: 0,
        ...output,
      } as OutputConfiguration)) as ESP32_PCA9685Output;
      await created.setStateAsync({
        value: 60,
        controlMode: ControlMode.automatic,
        logTime: new Date(),
      } as OutputModeState);
      statusStub.returns(connected);
      return { esp32Connections, requestStub, statusStub, pca9685, output: created, logger };
    }

    const writes = (requestStub: sinon.SinonStub) =>
      requestStub.args.filter((args) => args[1] === "pca9685Write");

    it("sends the failsafe value and then the current value after a handshake", async function () {
      const { esp32Connections, requestStub, output } = await setupAsync({ failsafeValue: 25 });

      esp32Connections.emit("established", 1);
      await flush();

      assert.deepEqual(requestStub.args, [
        [1, "pca9685FailsafeClear", {}],
        [1, "pca9685Failsafe", { address: "0x40", pin: 4, value: 25 }],
        [1, "pca9685Write", { address: "0x40", pin: 4, value: 60 }],
      ]);
      assert.equal(output.state.lastValue, 60);
    });

    it("retries a failed resync with backoff until it succeeds", async function () {
      const { esp32Connections, requestStub, output } = await setupAsync();
      const clock = sinon.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const timeout = new ESP32RequestError("timeout", "pca9685Write timed out");
      requestStub.withArgs(1, "pca9685Write").onCall(0).rejects(timeout);
      requestStub.withArgs(1, "pca9685Write").onCall(1).rejects(timeout);

      esp32Connections.emit("established", 1);
      await clock.tickAsync(0);
      assert.lengthOf(writes(requestStub), 1);
      assert.isNull(output.state.lastValue);

      await clock.tickAsync(999);
      assert.lengthOf(writes(requestStub), 1);
      await clock.tickAsync(1);
      assert.lengthOf(writes(requestStub), 2);

      await clock.tickAsync(1999);
      assert.lengthOf(writes(requestStub), 2);
      await clock.tickAsync(1);
      assert.lengthOf(writes(requestStub), 3);
      assert.equal(output.state.lastValue, 60);

      await clock.tickAsync(60000);
      assert.lengthOf(writes(requestStub), 3);
    });

    it("retries when sending the failsafe value fails", async function () {
      const { esp32Connections, requestStub } = await setupAsync();
      const clock = sinon.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      requestStub
        .withArgs(1, "pca9685Failsafe")
        .onCall(0)
        .rejects(new ESP32RequestError("timeout", "pca9685Failsafe timed out"));

      esp32Connections.emit("established", 1);
      await clock.tickAsync(0);
      assert.lengthOf(writes(requestStub), 0);

      await clock.tickAsync(1000);
      assert.lengthOf(writes(requestStub), 1);
    });

    it("writes the value again on the next execution after a resync failed", async function () {
      const { esp32Connections, requestStub, statusStub, output } = await setupAsync();
      const clock = sinon.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      requestStub
        .withArgs(1, "pca9685Write")
        .onCall(0)
        .rejects(new ESP32RequestError("timeout", "pca9685Write timed out"));

      esp32Connections.emit("established", 1);
      await clock.tickAsync(0);
      statusStub.returns(unreachable);
      await clock.tickAsync(1000);
      assert.lengthOf(writes(requestStub), 1);

      await output.executeStateAsync();
      assert.lengthOf(writes(requestStub), 2);
      assert.equal(output.state.lastValue, 60);
    });

    it("stops retrying when the session drops", async function () {
      const { esp32Connections, requestStub, statusStub, output } = await setupAsync();
      const clock = sinon.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      requestStub
        .withArgs(1, "pca9685Write")
        .rejects(new ESP32RequestError("disconnected", "the connection closed"));

      esp32Connections.emit("established", 1);
      await clock.tickAsync(0);
      assert.lengthOf(writes(requestStub), 1);

      statusStub.returns(unreachable);
      await clock.tickAsync(120000);
      assert.lengthOf(writes(requestStub), 1);
      assert.isNull(output.state.lastValue);
    });

    it("lets a newer resync replace one that is waiting to retry", async function () {
      const { esp32Connections, requestStub } = await setupAsync();
      const clock = sinon.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      requestStub
        .withArgs(1, "pca9685Write")
        .onCall(0)
        .rejects(new ESP32RequestError("timeout", "pca9685Write timed out"));

      esp32Connections.emit("established", 1);
      await clock.tickAsync(0);
      esp32Connections.emit("established", 1);
      await clock.tickAsync(0);
      assert.lengthOf(writes(requestStub), 2);

      await clock.tickAsync(60000);
      assert.lengthOf(writes(requestStub), 2);
    });

    it("stops retrying once the output is disposed", async function () {
      const { esp32Connections, requestStub, output } = await setupAsync();
      const clock = sinon.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      requestStub
        .withArgs(1, "pca9685Write")
        .onCall(0)
        .rejects(new ESP32RequestError("timeout", "pca9685Write timed out"));

      esp32Connections.emit("established", 1);
      await clock.tickAsync(0);
      await output[Symbol.asyncDispose]();
      const writesAfterDispose = writes(requestStub).length;

      await clock.tickAsync(60000);
      assert.lengthOf(writes(requestStub), writesAfterDispose);
    });

    it("writes the value even when the firmware does not know pca9685Failsafe", async function () {
      const { esp32Connections, requestStub, output } = await setupAsync();
      requestStub
        .withArgs(1, "pca9685Failsafe")
        .rejects(new ESP32RequestError("unknown_op", "unknown op"));

      esp32Connections.emit("established", 1);
      await flush();

      assert.lengthOf(writes(requestStub), 1);
      assert.equal(output.state.lastValue, 60);
    });

    it("resyncs on outputsReset for its own chip only", async function () {
      const { esp32Connections, requestStub } = await setupAsync({ address: "0x4A" });

      esp32Connections.emit("event", 2, { event: "outputsReset", address: "0x4a" });
      esp32Connections.emit("event", 1, { event: "outputsReset", address: "0x40" });
      await flush();
      assert.isTrue(requestStub.notCalled);

      esp32Connections.emit("event", 1, { event: "outputsReset", address: "0x4a" });
      await flush();
      assert.deepEqual(writes(requestStub), [
        [1, "pca9685Write", { address: "0x4A", pin: 4, value: 60 }],
      ]);
    });

    it("resyncs when created while the subcontroller is connected", async function () {
      const { requestStub, pca9685, statusStub } = await setupAsync();
      requestStub.resetHistory();
      statusStub.returns(connected);

      await pca9685.createOutputAsync({
        id: 2,
        model: Models.ESP32_PCA9685,
        subcontrollerId: 1,
        address: "0x40",
        name: "test output 2",
        pin: "5",
        isPwm: true,
        isInvertedPwm: false,
        failsafeValue: null,
      } as OutputConfiguration);
      await flush();

      assert.deepEqual(requestStub.args, [
        [1, "pca9685Failsafe", { address: "0x40", pin: 5, value: null }],
        [1, "pca9685Write", { address: "0x40", pin: 5, value: 0 }],
      ]);
    });

    it("sends the failsafe value as the device writes it", async function () {
      const cases: Array<[Partial<OutputConfiguration>, number | null]> = [
        [{ failsafeValue: 30 }, 30],
        [{ failsafeValue: 30, isInvertedPwm: true }, 70],
        [{ failsafeValue: 0, isInvertedPwm: true }, 100],
        [{ failsafeValue: 30, isPwm: false }, 100],
        [{ failsafeValue: null, isInvertedPwm: true }, null],
      ];
      for (const [output, expected] of cases) {
        const { esp32Connections, requestStub } = await setupAsync(output);
        esp32Connections.emit("established", 1);
        await flush();
        assert.deepEqual(
          requestStub.args[1],
          [1, "pca9685Failsafe", { address: "0x40", pin: 4, value: expected }],
          JSON.stringify(output),
        );
        sinon.restore();
        sinon.stub(mockSubcontrollersRepo, "getAllAsync").resolves([
          {
            id: 1,
            type: "ESP32",
            hostName: "sproot-device.local",
            name: "PCA9685 Controller",
            deviceKey: null,
            pendingDeviceKey: null,
            hotspotPassword: null,
            pendingHotspotPassword: null,
          },
        ]);
      }
    });

    it("sends a changed failsafe value while connected, and logs a failure", async function () {
      const { requestStub, statusStub, output, logger } = await setupAsync();

      output.updateFailsafeValue(80);
      await flush();
      assert.deepEqual(requestStub.args, [
        [1, "pca9685Failsafe", { address: "0x40", pin: 4, value: 80 }],
      ]);

      requestStub.rejects(new ESP32RequestError("timeout", "pca9685Failsafe timed out"));
      output.updateFailsafeValue(90);
      await flush();
      assert.isTrue(logger.error.calledOnce);
      assert.strictEqual(
        logger.error.firstCall.args[0],
        "Failed to send the failsafe value of output",
      );
      assert.deepInclude(logger.error.firstCall.args[1], {
        "sproot.output.id": output.id,
        "sproot.subcontroller.id": 1,
      });
      assert.instanceOf(logger.error.firstCall.args[1].err, ESP32RequestError);

      requestStub.resetHistory();
      statusStub.returns(unreachable);
      output.updateFailsafeValue(null);
      await flush();
      assert.isTrue(requestStub.notCalled);
      assert.isNull(output.failsafeValue);
    });

    it("turns an output off on dispose and clears its failsafe, whatever its failsafe value", async function () {
      for (const failsafeValue of [null, 35]) {
        const { requestStub, output } = await setupAsync({ failsafeValue });

        await output[Symbol.asyncDispose]();

        assert.deepEqual(requestStub.args, [
          [1, "pca9685Write", { address: "0x40", pin: 4, value: 0 }],
          [1, "pca9685Failsafe", { address: "0x40", pin: 4, value: null }],
        ]);
        sinon.restore();
        sinon.stub(mockSubcontrollersRepo, "getAllAsync").resolves([
          {
            id: 1,
            type: "ESP32",
            hostName: "sproot-device.local",
            name: "PCA9685 Controller",
            deviceKey: null,
            pendingDeviceKey: null,
            hotspotPassword: null,
            pendingHotspotPassword: null,
          },
        ]);
      }
    });

    it("turns an inverted output off on dispose", async function () {
      const { requestStub, output } = await setupAsync({ isInvertedPwm: true });

      await output[Symbol.asyncDispose]();

      assert.deepEqual(writes(requestStub), [
        [1, "pca9685Write", { address: "0x40", pin: 4, value: 100 }],
      ]);
    });

    it("sends no value after dispose when a resync was waiting for its failsafe reply", async function () {
      const { esp32Connections, requestStub, output } = await setupAsync();
      let finishFailsafe!: () => void;
      requestStub
        .withArgs(1, "pca9685Failsafe")
        .onFirstCall()
        .returns(
          new Promise((resolve) => {
            finishFailsafe = () => resolve({});
          }),
        );
      esp32Connections.emit("established", 1);
      await flush();

      await output[Symbol.asyncDispose]();
      finishFailsafe();
      await flush();

      assert.deepEqual(writes(requestStub), [
        [1, "pca9685Write", { address: "0x40", pin: 4, value: 0 }],
      ]);
    });

    it("does not resync an output with an invalid pin", async function () {
      const { esp32Connections, requestStub, logger } = await setupAsync({ pin: "16" });

      esp32Connections.emit("established", 1);
      await flush();

      assert.deepEqual(requestStub.args, [[1, "pca9685FailsafeClear", {}]]);
      assert.isTrue(logger.error.calledOnce);
    });

    describe("clearing failsafe values after a handshake", function () {
      async function addOutputAsync(
        pca9685: ESP32_PCA9685,
        output: Partial<OutputConfiguration>,
      ): Promise<void> {
        await pca9685.createOutputAsync({
          model: Models.ESP32_PCA9685,
          address: "0x40",
          name: "another output",
          isPwm: true,
          isInvertedPwm: false,
          failsafeValue: 0,
          ...output,
        } as OutputConfiguration);
      }

      it("waits for the clear before any output sends its failsafe value", async function () {
        const { esp32Connections, requestStub } = await setupAsync({ failsafeValue: 25 });
        let finishClear!: () => void;
        requestStub
          .withArgs(1, "pca9685FailsafeClear")
          .returns(
            new Promise<Record<string, never>>((resolve) => (finishClear = () => resolve({}))),
          );

        esp32Connections.emit("established", 1);
        await flush();
        assert.deepEqual(requestStub.args, [[1, "pca9685FailsafeClear", {}]]);

        finishClear();
        await flush();
        assert.deepEqual(requestStub.args.slice(1), [
          [1, "pca9685Failsafe", { address: "0x40", pin: 4, value: 25 }],
          [1, "pca9685Write", { address: "0x40", pin: 4, value: 60 }],
        ]);
      });

      it("resyncs every output on the subcontroller and none on others", async function () {
        const { esp32Connections, requestStub, pca9685, statusStub } = await setupAsync();
        statusStub.returns({ state: "unreachable", since: new Date().toISOString() });
        await addOutputAsync(pca9685, { id: 2, subcontrollerId: 1, pin: "5", failsafeValue: 40 });
        await addOutputAsync(pca9685, { id: 3, subcontrollerId: 2, pin: "6" });
        statusStub.returns(connected);
        requestStub.resetHistory();

        esp32Connections.emit("established", 1);
        await flush();

        assert.deepEqual(requestStub.args[0], [1, "pca9685FailsafeClear", {}]);
        const failsafes = requestStub.args.filter((args) => args[1] === "pca9685Failsafe");
        assert.sameDeepMembers(failsafes, [
          [1, "pca9685Failsafe", { address: "0x40", pin: 4, value: 0 }],
          [1, "pca9685Failsafe", { address: "0x40", pin: 5, value: 40 }],
        ]);
        assert.isTrue(requestStub.args.every((args) => args[0] === 1));
      });

      it("resyncs without a warning when the firmware does not know the clear", async function () {
        const { esp32Connections, requestStub, logger } = await setupAsync();
        requestStub
          .withArgs(1, "pca9685FailsafeClear")
          .rejects(new ESP32RequestError("unknown_op", "unknown op"));

        esp32Connections.emit("established", 1);
        await flush();

        assert.lengthOf(writes(requestStub), 1);
        assert.isTrue(logger.warn.notCalled);
      });

      it("warns and still resyncs when the clear fails", async function () {
        const { esp32Connections, requestStub, logger } = await setupAsync();
        requestStub
          .withArgs(1, "pca9685FailsafeClear")
          .rejects(new ESP32RequestError("timeout", "pca9685FailsafeClear timed out"));

        esp32Connections.emit("established", 1);
        await flush();

        assert.isTrue(logger.warn.calledOnce);
        assert.isTrue(
          logger.warn.calledWith("Failed to clear the failsafe values on subcontroller", {
            "sproot.subcontroller.id": 1,
            err: sinon.match.instanceOf(ESP32RequestError),
          }),
        );
        assert.lengthOf(writes(requestStub), 1);
      });

      it("resyncs nothing when disposed while the clear is waiting", async function () {
        const { esp32Connections, requestStub, pca9685 } = await setupAsync();
        let finishClear!: () => void;
        requestStub
          .withArgs(1, "pca9685FailsafeClear")
          .returns(
            new Promise<Record<string, never>>((resolve) => (finishClear = () => resolve({}))),
          );

        esp32Connections.emit("established", 1);
        await flush();
        await pca9685[Symbol.asyncDispose]();
        assert.equal(esp32Connections.listenerCount("established"), 0);
        requestStub.resetHistory();

        finishClear();
        await flush();
        assert.isTrue(requestStub.notCalled);
      });
    });
  });
});
