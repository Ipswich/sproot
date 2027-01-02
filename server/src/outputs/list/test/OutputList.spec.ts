import { OutputList } from "../OutputList";
import { OutputConfiguration } from "../../OutputConfiguration";
import type { IOutputsRepository } from "../../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { Subcontroller } from "../../../subcontrollers/Subcontroller";
import { DeviceHistory } from "../../../history/QueryTypes";
import { EventEmitter } from "events";
import { Pca9685Driver } from "pca9685";
import { Client } from "tplink-smarthome-api";
import { ControlMode } from "../../base/IOutputBase";
import { OutputModeState } from "../../OutputModeState";

import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { Models } from "@sproot/common/outputs/Models";
import { ESP32ConnectionRegistry } from "../../../esp32/ESP32ConnectionRegistry";
import { OutputGroup } from "../../OutputGroup";
import { PCA9685, PCA9685Output } from "../../PCA9685";
import { TPLinkSmartPlugs } from "../../TPLinkSmartPlugs";
import { IEventBus } from "../../../eventbus/IEventBus";
import { MemoryEventBus } from "../../../eventbus/MemoryEventBus";
import { OutputCondition } from "../../../automation/conditions/OutputCondition";
import { IAutomationEventPayload } from "../../../automation/IAutomationEventPayload";
import { AutomationsEvaluatedEvent } from "../../../eventbus/events/automations/AutomationsEvaluatedEvent";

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
    data: null as unknown as DeviceHistory,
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

function stubSetDutyCycle() {
  return sinon
    .stub(Pca9685Driver.prototype, "setDutyCycle")
    .callsFake((_channel, _dutyCycle, _onStep, callback) => callback?.(undefined));
}

const mockOutputsRepo = createMockOutputsRepo();
const mockOutputActionsRepo = createMockOutputActionsRepo();
const mockSubcontrollersRepo = createMockSubcontrollersRepo();

describe("OutputList.ts tests", function () {
  afterEach(() => {
    sinon.restore();
  });
  describe("initializeOrRegnerateAsync", function () {
    it("should create, update, and delete outputs.", async function () {
      const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
      sinon.createStubInstance(Pca9685Driver);

      const getAllAsyncStub = sinon.stub(mockOutputsRepo, "getAllAsync").resolves([
        {
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 1",
          pin: "0",
          isPwm: true,
          isInvertedPwm: false,
          color: "blue",
        } as OutputConfiguration,
        {
          id: 2,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 2",
          color: "lime",
          pin: "1",
          isPwm: false,
          isInvertedPwm: false,
        } as OutputConfiguration,
        {
          id: 3,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 3",
          color: "green",
          pin: "2",
          isPwm: true,
          isInvertedPwm: true,
        } as OutputConfiguration,
        {
          id: 4,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 4",
          pin: "3",
          isPwm: false,
          isInvertedPwm: true,
        } as OutputConfiguration,
        {
          id: 5,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 5",
          pin: "4",
          parentOutputId: 6,
          isPwm: true,
          isInvertedPwm: true,
        } as OutputConfiguration,
        {
          id: 6,
          model: Models.OUTPUT_GROUP,
          name: "Test Output Group",
          color: "white",
          automationTimeout: 30,
          address: "",
          pin: "",
          isPwm: false,
          isInvertedPwm: false,
          deviceZoneId: null,
          subcontrollerId: null,
        } as OutputConfiguration,
        {
          id: 7,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 6",
          pin: "5",
          parentOutputId: 6,
          isPwm: false,
          isInvertedPwm: true,
        } as OutputConfiguration,
      ]);
      sinon.stub(winston, "createLogger").callsFake(
        () =>
          ({
            info: () => {},
            error: () => {},
            warn: () => {},
            debug: () => {},
            startTimer: () => ({ done: () => {} }) as winston.Profiler,
          }) as unknown as winston.Logger,
      );
      const logger = winston.createLogger();
      const eventBus = new MemoryEventBus(logger);

      // Create
      await using outputList = await OutputList.createInstanceAsync(
        eventBus,
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        esp32Connections,
        5,
        5,
        5,
        logger,
      );
      assert.equal(Object.keys(outputList.outputs).length, 7);
      assert.equal("lime", outputList.outputs["2"]!.color);
      assert.equal("green", outputList.outputs["3"]!.color);
      assert.equal("white", outputList.outputs["6"]!.color);
      assert.equal(Object.keys((outputList.outputs["6"]! as OutputGroup).outputs).length, 2);

      // Update and delete
      getAllAsyncStub.resolves([
        {
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "1 tuptuo tset",
          pin: "0",
          isPwm: false,
          isInvertedPwm: true,
          color: "pink",
        } as OutputConfiguration,
        {
          id: 5,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 5",
          pin: "4",
          isPwm: true,
          isInvertedPwm: true,
        } as OutputConfiguration,
        {
          id: 6,
          model: Models.OUTPUT_GROUP,
          name: "Test Output Group",
          color: "white",
          automationTimeout: 30,
          address: "",
          pin: "",
          isPwm: false,
          isInvertedPwm: false,
          deviceZoneId: null,
          subcontrollerId: null,
        } as OutputConfiguration,
        {
          id: 7,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 6",
          pin: "5",
          parentOutputId: 6,
          isPwm: false,
          isInvertedPwm: true,
        } as OutputConfiguration,
      ]);
      await outputList.regenerateAsync();

      assert.equal(Object.keys(outputList.outputs).length, 4);
      assert.equal(outputList.outputs["1"]!.name, "1 tuptuo tset");
      assert.equal(outputList.outputs["1"]!.isPwm, false);
      assert.equal(outputList.outputs["1"]!.isInvertedPwm, false);
      assert.equal(outputList.outputs["1"]!.color, "pink");
      assert.equal(Object.keys((outputList.outputs["6"]! as OutputGroup).outputs).length, 1);
    });
  });

  describe("model change", function () {
    const hosted: OutputConfiguration = {
      id: 1,
      model: Models.ESP32_PCA9685,
      subcontrollerId: 7,
      address: "0x40",
      name: "lamp",
      pin: "3",
      deviceZoneId: null,
      parentOutputId: 2,
      isPwm: true,
      isInvertedPwm: false,
      color: "red",
      automationTimeout: 30,
      failsafeValue: 0,
    };
    const group: OutputConfiguration = {
      ...hosted,
      id: 2,
      model: Models.OUTPUT_GROUP,
      subcontrollerId: null,
      address: "",
      name: "group",
      pin: "",
      parentOutputId: null,
    };
    const local: OutputConfiguration = { ...hosted, model: Models.PCA9685, subcontrollerId: null };

    async function createListAsync() {
      const getAllAsyncStub = sinon
        .stub(mockOutputsRepo, "getAllAsync")
        .resolves([{ ...hosted }, { ...group }]);
      sinon
        .stub(mockSubcontrollersRepo, "getAllAsync")
        .resolves([{ id: 7, name: "shed", hostName: "shed.local" } as Subcontroller]);
      const logger = {
        info: () => {},
        warn: () => {},
        error: sinon.spy(),
        debug: () => {},
        verbose: () => {},
        startTimer: () => ({ done: () => {} }) as winston.Profiler,
      };
      const outputList = await OutputList.createInstanceAsync(
        new MemoryEventBus(logger as unknown as winston.Logger),
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        sinon.createStubInstance(ESP32ConnectionRegistry),
        5,
        5,
        5,
        logger as unknown as winston.Logger,
      );
      return { outputList, getAllAsyncStub, logger };
    }

    it("replaces the output, clears its host and frees its old pin", async function () {
      stubSetDutyCycle();
      const { outputList, getAllAsyncStub } = await createListAsync();
      await using _outputList = outputList;
      const original = outputList.outputs["1"]!;
      const dispose = sinon.spy(original, Symbol.asyncDispose);
      const freePinsAsync = async () =>
        (await outputList.getAvailableDevices(Models.ESP32_PCA9685, "0x40", true, 7))[0]!.pins!;
      assert.notInclude(await freePinsAsync(), "3");

      getAllAsyncStub.resolves([{ ...local }, { ...group }]);
      await outputList.regenerateAsync();

      assert.isTrue(dispose.calledOnce);
      const replacement = outputList.outputs["1"]!;
      assert.notStrictEqual(replacement, original);
      assert.equal(replacement.model, Models.PCA9685);
      assert.isNull(outputList.outputData["1"]!.subcontrollerId);
      assert.include(await freePinsAsync(), "3");
      assert.deepEqual((outputList.outputs["2"] as OutputGroup).getChildren(), [replacement]);
    });

    it("logs an error and keeps the output when it cannot be disposed of", async function () {
      const { outputList, getAllAsyncStub, logger } = await createListAsync();
      await using _outputList = outputList;
      const original = outputList.outputs["1"]!;
      const dispose = sinon.stub(original, Symbol.asyncDispose).rejects(new Error("stuck"));

      getAllAsyncStub.resolves([{ ...local }, { ...group }]);
      await outputList.regenerateAsync();
      dispose.restore();

      assert.isTrue(logger.error.calledWith("Could not replace output"));
      assert.strictEqual(outputList.outputs["1"], original);
    });
  });

  describe("hardware change", function () {
    const output: OutputConfiguration = {
      id: 1,
      model: Models.PCA9685,
      subcontrollerId: null,
      address: "0x40",
      name: "lamp",
      pin: "3",
      deviceZoneId: null,
      parentOutputId: null,
      isPwm: true,
      isInvertedPwm: false,
      color: "red",
      automationTimeout: 30,
      failsafeValue: 20,
    };
    const hosted: OutputConfiguration = {
      ...output,
      model: Models.ESP32_PCA9685,
      subcontrollerId: 7,
    };
    const plugOutput: OutputConfiguration = {
      ...output,
      model: Models.TPLINK_SMART_PLUG,
      address: "192.0.2.1",
      pin: "outlet-1",
      isPwm: false,
    };
    const group: OutputConfiguration = {
      ...output,
      id: 2,
      model: Models.OUTPUT_GROUP,
      address: "",
      name: "group",
      pin: "",
      isPwm: false,
    };
    const manual = (value: number) =>
      ({ value, controlMode: ControlMode.manual, logTime: new Date() }) as OutputModeState;

    async function createListAsync(rows: OutputConfiguration[]) {
      const discovery = sinon.stub(Client.prototype, "startDiscovery").returnsThis();
      const setDutyCycle = stubSetDutyCycle();
      const getAllAsyncStub = sinon.stub(mockOutputsRepo, "getAllAsync").resolves(rows);
      sinon
        .stub(mockSubcontrollersRepo, "getAllAsync")
        .resolves([
          { id: 7, name: "shed", hostName: "shed.local" } as Subcontroller,
          { id: 8, name: "barn", hostName: "barn.local" } as Subcontroller,
        ]);
      const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
      esp32Connections.statusOf.returns({ state: "connected" } as ReturnType<
        ESP32ConnectionRegistry["statusOf"]
      >);
      const logger = {
        info: () => {},
        warn: () => {},
        error: sinon.spy(),
        debug: () => {},
        verbose: () => {},
        startTimer: () => ({ done: () => {} }) as winston.Profiler,
      };
      const outputList = await OutputList.createInstanceAsync(
        new MemoryEventBus(logger as unknown as winston.Logger),
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        esp32Connections,
        5,
        5,
        5,
        logger as unknown as winston.Logger,
      );
      const client = discovery.firstCall.thisValue as unknown as EventEmitter;
      return { outputList, getAllAsyncStub, setDutyCycle, esp32Connections, client, logger };
    }

    async function setManualAsync(outputList: OutputList, id: string, value: number) {
      await outputList.setStateAsync(id, manual(value));
      await outputList.updateControlModeAsync(id, ControlMode.manual);
    }

    /** Holds the first state write, which a replacement makes when it starts to take over the old state. */
    function blockTakeover() {
      let startTakeover!: () => void;
      let finishWrite!: () => void;
      const takeoverStarted = new Promise<void>((resolve) => {
        startTakeover = resolve;
      });
      const write = new Promise<void>((resolve) => {
        finishWrite = resolve;
      });
      const updateState = sinon.stub(mockOutputsRepo, "updateLastOutputStateAsync").resolves();
      updateState.onFirstCall().callsFake(() => {
        startTakeover();
        return write;
      });
      return { takeoverStarted, finishWrite };
    }

    /** Publishes an evaluation that triggers the given automations, some seconds after `start`. */
    function createPublisher(eventBus: IEventBus, start: number) {
      return async (automationIds: number[], seconds: number) => {
        const triggered = new Map(
          automationIds.map((id) => [id, { automationId: id } as IAutomationEventPayload]),
        );
        await eventBus.publishAsync(
          new AutomationsEvaluatedEvent(
            { triggered, evaluated: triggered },
            new Date(start + seconds * 1000),
          ),
        );
        await new Promise((resolve) => setImmediate(resolve));
      };
    }

    function stubAction(value: number) {
      sinon
        .stub(mockOutputActionsRepo, "getActionsByOutputIdAsync")
        .resolves([{ id: 1, outputId: 1, automationId: 4, value, precedence: "Normal" }]);
    }

    function createPlug(childId: string) {
      return Object.assign(new EventEmitter(), {
        childId,
        host: plugOutput.address,
        supportsEmeter: false,
        setPowerState: sinon.stub().resolves(true),
      });
    }

    for (const [field, change] of [
      ["pin", { pin: "5" }],
      ["address", { address: "0x41" }],
    ] as const) {
      it(`turns the old channel off and drives the new one when the ${field} changes`, async function () {
        const { outputList, getAllAsyncStub, setDutyCycle } = await createListAsync([output]);
        await using _outputList = outputList;
        const original = outputList.outputs["1"]!;
        await setManualAsync(outputList, "1", 40);
        setDutyCycle.resetHistory();

        getAllAsyncStub.resolves([{ ...output, ...change }]);
        await outputList.regenerateAsync();

        const replacement = outputList.outputs["1"]!;
        assert.notStrictEqual(replacement, original);
        assert.include(replacement, change);
        assert.equal(replacement.controlMode, ControlMode.manual);
        assert.equal(replacement.value, 40);
        assert.deepEqual(setDutyCycle.args[0]!.slice(0, 2), [3, 0]);
        assert.deepEqual(setDutyCycle.args.at(-1)!.slice(0, 2), [parseInt(replacement.pin), 0.4]);
        const [oldDevice] = await outputList.getAvailableDevices(Models.PCA9685, "0x40", true);
        assert.include(oldDevice!.pins!, "3");
        const [newDevice] = await outputList.getAvailableDevices(
          Models.PCA9685,
          replacement.address,
          true,
        );
        assert.notInclude(newDevice!.pins!, replacement.pin);
      });
    }

    it("drives the old channel fully on when an inverted output moves", async function () {
      const inverted = { ...output, isInvertedPwm: true };
      const { outputList, getAllAsyncStub, setDutyCycle } = await createListAsync([inverted]);
      await using _outputList = outputList;
      await setManualAsync(outputList, "1", 40);

      getAllAsyncStub.resolves([{ ...inverted, pin: "5" }]);
      await outputList.regenerateAsync();

      const lastValueOf = (channel: number) =>
        setDutyCycle.args.filter(([writtenChannel]) => writtenChannel === channel).at(-1)![1];
      assert.equal(lastValueOf(3), 1);
      assert.equal(lastValueOf(5), 0.6);
    });

    it("keeps the automatic value until the next automation run", async function () {
      const { outputList, getAllAsyncStub } = await createListAsync([output]);
      await using _outputList = outputList;
      await outputList.setAndExecuteStateAsync("1", {
        ...manual(60),
        controlMode: ControlMode.automatic,
      });

      getAllAsyncStub.resolves([{ ...output, pin: "5" }]);
      await outputList.regenerateAsync();

      assert.equal(outputList.outputs["1"]!.controlMode, ControlMode.automatic);
      assert.equal(outputList.outputs["1"]!.value, 60);
    });

    it("lets two outputs swap pins", async function () {
      const other = { ...output, id: 3, pin: "4" };
      const { outputList, getAllAsyncStub, setDutyCycle } = await createListAsync([output, other]);
      await using _outputList = outputList;
      await setManualAsync(outputList, "1", 40);
      await setManualAsync(outputList, "3", 70);

      getAllAsyncStub.resolves([
        { ...output, pin: "4" },
        { ...other, pin: "3" },
      ]);
      await outputList.regenerateAsync();

      const lastValueOf = (channel: number) =>
        setDutyCycle.args.filter(([writtenChannel]) => writtenChannel === channel).at(-1)![1];
      assert.equal(lastValueOf(4), 0.4);
      assert.equal(lastValueOf(3), 0.7);
    });

    it("keeps an output on when another one leaves its pin", async function () {
      const other = { ...output, id: 3, pin: "4" };
      const { outputList, getAllAsyncStub, setDutyCycle } = await createListAsync([output, other]);
      await using _outputList = outputList;
      await setManualAsync(outputList, "1", 40);
      await setManualAsync(outputList, "3", 70);

      getAllAsyncStub.resolves([{ ...output, pin: "4" }, other]);
      await outputList.regenerateAsync();
      getAllAsyncStub.resolves([
        { ...output, pin: "4" },
        { ...other, pin: "3" },
      ]);
      await outputList.regenerateAsync();

      const lastValueOf = (channel: number) =>
        setDutyCycle.args.filter(([writtenChannel]) => writtenChannel === channel).at(-1)![1];
      assert.equal(lastValueOf(4), 0.4);
      assert.equal(lastValueOf(3), 0.7);
    });

    it("keeps the value and failsafe of an ESP32 output when another one leaves its pin", async function () {
      const other = { ...hosted, id: 3, failsafeValue: 60 };
      const { outputList, getAllAsyncStub, esp32Connections } = await createListAsync([
        hosted,
        other,
      ]);
      await using _outputList = outputList;
      await setManualAsync(outputList, "1", 40);

      getAllAsyncStub.resolves([hosted]);
      await outputList.regenerateAsync();
      await new Promise((resolve) => setImmediate(resolve));

      const lastValueOf = (operation: string) =>
        esp32Connections.requestAsync.args.filter(([, op]) => op === operation).at(-1)![2];
      assert.deepEqual(lastValueOf("pca9685Write"), { address: "0x40", pin: 3, value: 40 });
      assert.deepEqual(lastValueOf("pca9685Failsafe"), { address: "0x40", pin: 3, value: 20 });
    });

    it("keeps a plug on and listened to when another output leaves its outlet", async function () {
      const other = { ...plugOutput, id: 3 };
      const { outputList, getAllAsyncStub, client } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      getAllAsyncStub.resolves([plugOutput, other]);
      await outputList.regenerateAsync();
      const plug = createPlug("outlet-1");
      client.emit("plug-new", plug);
      await setManualAsync(outputList, "1", 100);
      await setManualAsync(outputList, "3", 100);
      plug.setPowerState.resetHistory();

      getAllAsyncStub.resolves([plugOutput, { ...other, pin: "outlet-2" }]);
      await outputList.regenerateAsync();

      assert.isTrue(plug.setPowerState.neverCalledWith(false));
      plug.emit("power-off");
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(outputList.outputs["1"]!.value, 0);
    });

    it("sends the value again when PWM or inversion changes", async function () {
      const inverted = { ...output, isInvertedPwm: true };
      const { outputList, getAllAsyncStub, setDutyCycle } = await createListAsync([inverted]);
      await using _outputList = outputList;
      await setManualAsync(outputList, "1", 40);
      const lastWrite = () => setDutyCycle.args.at(-1)!.slice(0, 2);
      assert.deepEqual(lastWrite(), [3, 0.6]);

      getAllAsyncStub.resolves([output]);
      await outputList.regenerateAsync();
      assert.deepEqual(lastWrite(), [3, 0.4]);

      getAllAsyncStub.resolves([{ ...output, isPwm: false }]);
      await outputList.regenerateAsync();
      assert.deepEqual(lastWrite(), [3, 1]);
      assert.equal(outputList.outputs["1"]!.value, 100);
    });

    it("leaves a plug as it is when only its address changes", async function () {
      const { outputList, getAllAsyncStub, client } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      const plug = createPlug("outlet-1");
      client.emit("plug-new", plug);
      await setManualAsync(outputList, "1", 100);
      plug.setPowerState.resetHistory();

      const address = "192.0.2.9";
      plug.host = address;
      getAllAsyncStub.resolves([{ ...plugOutput, address }]);
      await outputList.regenerateAsync();

      assert.isTrue(plug.setPowerState.notCalled);
      assert.equal(outputList.outputs["1"]!.address, address);
      const freeOutletsAsync = () =>
        outputList.getAvailableDevices(Models.TPLINK_SMART_PLUG, address, true);
      assert.isEmpty(await freeOutletsAsync());

      getAllAsyncStub.resolves([]);
      await outputList.regenerateAsync();
      assert.lengthOf(await freeOutletsAsync(), 1);
    });

    it("keeps an output condition met while its output is replaced", async function () {
      const { outputList, getAllAsyncStub } = await createListAsync([output]);
      await using _outputList = outputList;
      await setManualAsync(outputList, "1", 40);
      const condition = new OutputCondition(1, "allOf", 1, "greater", 10, null);
      assert.isTrue(condition.evaluate(outputList, new Date()));
      let finishLoad!: () => void;
      sinon.stub(mockOutputsRepo, "getLastOutputStateAsync").returns(
        new Promise((resolve) => {
          finishLoad = () => resolve([]);
        }),
      );

      getAllAsyncStub.resolves([{ ...output, pin: "5" }]);
      const update = outputList.regenerateAsync();
      await new Promise((resolve) => setImmediate(resolve));
      const isMetDuringUpdate = condition.evaluate(outputList, new Date());
      finishLoad();
      await update;

      assert.isTrue(isMetDuringUpdate);
      assert.isTrue(condition.evaluate(outputList, new Date()));
      getAllAsyncStub.resolves([]);
      await outputList.regenerateAsync();
      assert.isFalse(condition.evaluate(outputList, new Date()));
    });

    it("keeps the last automatic value visible until the replacement has taken it over", async function () {
      const { outputList, getAllAsyncStub } = await createListAsync([output]);
      await using _outputList = outputList;
      await outputList.setStateAsync("1", { ...manual(60), controlMode: ControlMode.automatic });
      const condition = new OutputCondition(1, "allOf", 1, "greater", 10, 30);
      assert.isTrue(condition.evaluate(outputList, new Date()));
      const { takeoverStarted, finishWrite } = blockTakeover();

      getAllAsyncStub.resolves([{ ...output, pin: "5" }]);
      const update = outputList.regenerateAsync();
      await takeoverStarted;
      const isMetDuringTakeover = condition.evaluate(outputList, new Date());
      finishWrite();
      await update;

      assert.isTrue(isMetDuringTakeover);
      assert.isTrue(condition.evaluate(outputList, new Date()));
      assert.equal(outputList.outputs["1"]!.value, 60);
    });

    it("keeps a value that an automation sets during the replacement", async function () {
      const { outputList, getAllAsyncStub, setDutyCycle } = await createListAsync([output]);
      await using _outputList = outputList;
      const { eventBus } = outputList.outputs["1"]!;
      sinon
        .stub(mockOutputActionsRepo, "getActionsByOutputIdAsync")
        .resolves([{ id: 1, outputId: 1, automationId: 4, value: 80, precedence: "Normal" }]);
      const { takeoverStarted, finishWrite } = blockTakeover();

      getAllAsyncStub.resolves([{ ...output, pin: "5" }]);
      const update = outputList.regenerateAsync();
      await takeoverStarted;
      const automations = new Map([[4, { automationId: 4 } as IAutomationEventPayload]]);
      await eventBus.publishAsync(
        new AutomationsEvaluatedEvent({ triggered: automations, evaluated: automations }),
      );
      await new Promise((resolve) => setImmediate(resolve));
      finishWrite();
      await update;

      assert.equal(outputList.outputs["1"]!.value, 80);
      assert.deepEqual(setDutyCycle.args.at(-1)!.slice(0, 2), [5, 0.8]);
    });

    it("waits for an automatic plug to turn off, with retries, before its output moves", async function () {
      const { outputList, getAllAsyncStub, client } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      const oldPlug = createPlug("outlet-1");
      client.emit("plug-new", oldPlug);
      await outputList.setAndExecuteStateAsync("1", {
        ...manual(100),
        controlMode: ControlMode.automatic,
      });
      const original = outputList.outputs["1"]!;
      oldPlug.setPowerState.resetHistory();
      let finishTurnOff!: () => void;
      oldPlug.setPowerState.onFirstCall().rejects(new Error("timeout"));
      oldPlug.setPowerState.onSecondCall().returns(
        new Promise((resolve) => {
          finishTurnOff = () => resolve(true);
        }),
      );

      getAllAsyncStub.resolves([{ ...plugOutput, pin: "outlet-2" }]);
      const update = outputList.regenerateAsync();
      await new Promise((resolve) => setImmediate(resolve));
      assert.strictEqual(outputList.outputs["1"], original);
      await original.executeStateAsync(true);
      finishTurnOff();
      await update;

      assert.deepEqual(
        oldPlug.setPowerState.args.map(([isOn]) => isOn),
        [false, false],
      );
      assert.equal(outputList.outputs["1"]!.pin, "outlet-2");
      assert.equal(outputList.outputs["1"]!.value, 100);
    });

    it("stops retrying to turn a plug on once its output has moved away", async function () {
      const { outputList, getAllAsyncStub, client } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      const oldPlug = createPlug("outlet-1");
      client.emit("plug-new", oldPlug);
      let failTurnOn!: () => void;
      oldPlug.setPowerState.onFirstCall().returns(
        new Promise((_resolve, reject) => {
          failTurnOn = () => reject(new Error("timeout"));
        }),
      );
      const turnOn = outputList.setAndExecuteStateAsync("1", {
        ...manual(100),
        controlMode: ControlMode.automatic,
      });
      await new Promise((resolve) => setImmediate(resolve));

      getAllAsyncStub.resolves([{ ...plugOutput, pin: "outlet-2" }]);
      await outputList.regenerateAsync();
      failTurnOn();
      await turnOn;

      assert.deepEqual(
        oldPlug.setPowerState.args.map(([isOn]) => isOn),
        [true, false],
      );
    });

    it("lists a moved output while its new plug has not answered yet", async function () {
      const { outputList, getAllAsyncStub, client } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      client.emit("plug-new", createPlug("outlet-1"));
      await setManualAsync(outputList, "1", 100);
      const newPlug = createPlug("outlet-2");
      let answer!: () => void;
      const turnOnSent = new Promise<void>((sent) => {
        newPlug.setPowerState.onFirstCall().callsFake(() => {
          sent();
          return new Promise((resolve) => {
            answer = () => resolve(true);
          });
        });
      });
      client.emit("plug-new", newPlug);

      getAllAsyncStub.resolves([{ ...plugOutput, pin: "outlet-2" }]);
      const update = outputList.regenerateAsync();
      await turnOnSent;
      const listed = outputList.outputData["1"];
      answer();
      await update;

      assert.equal(listed?.pin, "outlet-2");
      assert.equal(listed?.state.value, 100);
    });

    it("keeps the automation timeout running when an output moves", async function () {
      sinon
        .stub(mockOutputActionsRepo, "getActionsByOutputIdAsync")
        .resolves([{ id: 1, outputId: 1, automationId: 4, value: 80, precedence: "Normal" }]);
      const { outputList, getAllAsyncStub } = await createListAsync([output]);
      await using _outputList = outputList;
      const { eventBus } = outputList.outputs["1"]!;
      const publishAsync = createPublisher(eventBus, Date.now());
      await publishAsync([4], 0);
      assert.equal(outputList.outputs["1"]!.value, 80);

      getAllAsyncStub.resolves([{ ...output, pin: "5" }]);
      await outputList.regenerateAsync();

      await publishAsync([], output.automationTimeout - 1);
      assert.equal(outputList.outputs["1"]!.value, 80);
      await publishAsync([], output.automationTimeout + 1);
      assert.equal(outputList.outputs["1"]!.value, 0);
    });

    it("starts no new automation timeout when an output moves after its timeout has ended", async function () {
      stubAction(80);
      const { outputList, getAllAsyncStub } = await createListAsync([output]);
      await using _outputList = outputList;
      const ended = output.automationTimeout + 10;
      const publishAsync = createPublisher(
        outputList.outputs["1"]!.eventBus,
        Date.now() - ended * 1000,
      );
      await publishAsync([4], 0);

      getAllAsyncStub.resolves([{ ...output, pin: "5" }]);
      await outputList.regenerateAsync();
      await publishAsync([4], ended + 1);
      assert.equal(outputList.outputs["1"]!.value, 80);
      await publishAsync([], ended + 2);

      assert.equal(outputList.outputs["1"]!.value, 0);
    });

    it("turns a moved plug on when it is discovered during the automation timeout", async function () {
      stubAction(100);
      const { outputList, getAllAsyncStub, client } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      const publishAsync = createPublisher(outputList.outputs["1"]!.eventBus, Date.now());
      client.emit("plug-new", createPlug("outlet-1"));
      await publishAsync([4], 0);

      getAllAsyncStub.resolves([{ ...plugOutput, pin: "outlet-2" }]);
      await outputList.regenerateAsync();
      const newPlug = createPlug("outlet-2");
      client.emit("plug-new", newPlug);
      await new Promise((resolve) => setImmediate(resolve));

      assert.deepEqual(
        newPlug.setPowerState.args.map(([isOn]) => isOn),
        [true],
      );
    });

    it("sends a moved output's value again during the automation timeout after a failure", async function () {
      stubAction(100);
      const { outputList, getAllAsyncStub, client } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      const publishAsync = createPublisher(outputList.outputs["1"]!.eventBus, Date.now());
      client.emit("plug-new", createPlug("outlet-1"));
      await publishAsync([4], 0);
      const newPlug = createPlug("outlet-2");
      newPlug.setPowerState.rejects(new Error("timeout"));
      client.emit("plug-new", newPlug);

      getAllAsyncStub.resolves([{ ...plugOutput, pin: "outlet-2" }]);
      await outputList.regenerateAsync();
      newPlug.setPowerState.resetHistory();
      newPlug.setPowerState.resolves(true);
      sinon.useFakeTimers({ now: Date.now() + 5000, toFake: ["Date"] });
      await publishAsync([4], 5);
      await publishAsync([4], 6);

      assert.deepEqual(
        newPlug.setPowerState.args.map(([isOn]) => isOn),
        [true],
      );
    });

    it("applies a manual change made while a moved output's value is being sent", async function () {
      const { outputList, getAllAsyncStub, client } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      client.emit("plug-new", createPlug("outlet-1"));
      await setManualAsync(outputList, "1", 100);
      const newPlug = createPlug("outlet-2");
      let answer!: () => void;
      const turnOnSent = new Promise<void>((sent) => {
        newPlug.setPowerState.onFirstCall().callsFake(() => {
          sent();
          return new Promise((resolve) => {
            answer = () => {
              newPlug.emit("power-on");
              resolve(true);
            };
          });
        });
      });
      client.emit("plug-new", newPlug);

      getAllAsyncStub.resolves([{ ...plugOutput, pin: "outlet-2" }]);
      const update = outputList.regenerateAsync();
      await turnOnSent;
      await outputList.setAndExecuteStateAsync("1", manual(0));
      answer();
      await update;

      assert.deepEqual(
        newPlug.setPowerState.args.map(([isOn]) => isOn),
        [true, false],
      );
      assert.equal(outputList.outputs["1"]!.value, 0);
    });

    it("tries a failed replacement again, and keeps the output's state", async function () {
      const { outputList, getAllAsyncStub, setDutyCycle } = await createListAsync([output]);
      await using _outputList = outputList;
      await outputList.setAndExecuteStateAsync("1", {
        ...manual(40),
        controlMode: ControlMode.automatic,
      });
      const clock = sinon.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const getLastState = sinon.stub(mockOutputsRepo, "getLastOutputStateAsync").resolves([]);
      getLastState.onFirstCall().rejects(new Error("database unavailable"));

      getAllAsyncStub.resolves([{ ...output, pin: "5" }]);
      await outputList.regenerateAsync();
      assert.notProperty(outputList.outputs, "1");
      getAllAsyncStub.onCall(getAllAsyncStub.callCount).rejects(new Error("database unavailable"));
      for (const delayMs of [1000, 2000]) {
        clock.tick(delayMs);
        for (let i = 0; i < 20; i++) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      }

      assert.equal(outputList.outputs["1"]?.value, 40);
      assert.deepEqual(setDutyCycle.args.at(-1)!.slice(0, 2), [5, 0.4]);
      assert.equal(clock.countTimers(), 0);
    });

    it("leaves no listeners behind when an output cannot be created", async function () {
      const getLastState = sinon.stub(mockOutputsRepo, "getLastOutputStateAsync").resolves([]);
      getLastState.onFirstCall().rejects(new Error("database unavailable"));
      getLastState.onSecondCall().rejects(new Error("database unavailable"));
      const { outputList, client, esp32Connections } = await createListAsync([
        plugOutput,
        { ...hosted, id: 3 },
      ]);
      await using _outputList = outputList;
      assert.isEmpty(outputList.outputs);

      await outputList.regenerateAsync();
      const plug = createPlug("outlet-1");
      client.emit("plug-new", plug);

      assert.sameMembers(Object.keys(outputList.outputs), ["1", "3"]);
      assert.equal(plug.listenerCount("power-on"), 1);
      const countEventCalls = (method: sinon.SinonStub) =>
        method.args.filter(([name]) => name === "event").length;
      const { on, off } = esp32Connections;
      assert.equal(
        countEventCalls(on as sinon.SinonStub) - countEventCalls(off as sinon.SinonStub),
        1,
      );
    });

    it("turns off and frees a local output that has a subcontroller", async function () {
      const { outputList, getAllAsyncStub, setDutyCycle } = await createListAsync([
        { ...output, subcontrollerId: 7 },
      ]);
      await using _outputList = outputList;
      await setManualAsync(outputList, "1", 40);

      getAllAsyncStub.resolves([]);
      await outputList.regenerateAsync();

      assert.deepEqual(setDutyCycle.args.at(-1)!.slice(0, 2), [3, 0]);
      const [device] = await outputList.getAvailableDevices(Models.PCA9685, "0x40", true);
      assert.include(device!.pins!, "3");
    });

    it("tries again when the old plug does not turn off the first time", async function () {
      const { outputList, getAllAsyncStub, client } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      const oldPlug = createPlug("outlet-1");
      client.emit("plug-new", oldPlug);
      await setManualAsync(outputList, "1", 100);
      oldPlug.setPowerState.resetHistory();
      oldPlug.setPowerState.onFirstCall().rejects(new Error("timeout"));

      getAllAsyncStub.resolves([{ ...plugOutput, pin: "outlet-2" }]);
      await outputList.regenerateAsync();

      assert.deepEqual(
        oldPlug.setPowerState.args.map(([isOn]) => isOn),
        [false, false],
      );
    });

    it("rounds a group's value when its last PWM output moves and leaves it", async function () {
      const child = { ...output, parentOutputId: group.id };
      const relay = { ...output, id: 3, pin: "4", isPwm: false, parentOutputId: group.id };
      const { outputList, getAllAsyncStub } = await createListAsync([child, relay, group]);
      await using _outputList = outputList;
      await setManualAsync(outputList, "2", 50);

      getAllAsyncStub.resolves([{ ...child, pin: "5", parentOutputId: null }, relay, group]);
      await outputList.regenerateAsync();

      assert.isFalse(outputList.outputs["2"]!.isPwm);
      assert.equal(outputList.outputs["2"]!.value, 100);
    });

    it("puts the replacement in its group and keeps the group and its value", async function () {
      const child = { ...output, parentOutputId: group.id };
      const { outputList, getAllAsyncStub } = await createListAsync([child, group]);
      await using _outputList = outputList;
      const originalGroup = outputList.outputs["2"] as OutputGroup;
      await setManualAsync(outputList, "2", 40);

      getAllAsyncStub.resolves([{ ...child, pin: "5" }, group]);
      await outputList.regenerateAsync();

      assert.strictEqual(outputList.outputs["2"], originalGroup);
      assert.deepEqual(originalGroup.getChildren(), [outputList.outputs["1"]!]);
      assert.equal(outputList.outputs["1"]!.pin, "5");
      assert.equal(outputList.outputs["1"]!.value, 40);
      assert.isTrue(originalGroup.isPwm);
      assert.equal(originalGroup.value, 40);
    });

    it("moves an ESP32 output to another subcontroller, and can then delete it", async function () {
      const { outputList, getAllAsyncStub, esp32Connections, logger } = await createListAsync([
        hosted,
      ]);
      await using _outputList = outputList;
      const freePinsAsync = async (subcontrollerId: number) =>
        (
          await outputList.getAvailableDevices(Models.ESP32_PCA9685, "0x40", true, subcontrollerId)
        )[0]!.pins!;
      await setManualAsync(outputList, "1", 40);
      esp32Connections.requestAsync.resetHistory();

      getAllAsyncStub.resolves([{ ...hosted, subcontrollerId: 8 }]);
      await outputList.regenerateAsync();

      const device = { address: "0x40", pin: 3 };
      const requests = esp32Connections.requestAsync;
      assert.isTrue(requests.calledWith(7, "pca9685Write", { ...device, value: 0 }));
      assert.isTrue(requests.calledWith(7, "pca9685Failsafe", { ...device, value: null }));
      assert.isTrue(requests.calledWith(8, "pca9685Write", { ...device, value: 40 }));
      assert.isTrue(requests.calledWith(8, "pca9685Failsafe", { ...device, value: 20 }));
      assert.include(await freePinsAsync(7), "3");
      assert.notInclude(await freePinsAsync(8), "3");

      getAllAsyncStub.resolves([]);
      await outputList.regenerateAsync();
      assert.isEmpty(outputList.outputs);
      assert.include(await freePinsAsync(8), "3");
      assert.isTrue(logger.error.notCalled);
    });

    it("keeps the failsafe value of a new output on a deleted output's pin", async function () {
      const { outputList, getAllAsyncStub, esp32Connections } = await createListAsync([hosted]);
      await using _outputList = outputList;

      getAllAsyncStub.resolves([{ ...hosted, id: 9 }]);
      await outputList.regenerateAsync();
      await new Promise((resolve) => setImmediate(resolve));

      const failsafeRequests = esp32Connections.requestAsync.args.filter(
        ([, operation]) => operation === "pca9685Failsafe",
      );
      assert.deepEqual(failsafeRequests.at(-1)![2], { address: "0x40", pin: 3, value: 20 });
    });

    it("turns a manual plug off when its output moves to another outlet", async function () {
      const { outputList, getAllAsyncStub, client } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      const oldPlug = createPlug("outlet-1");
      const newPlug = createPlug("outlet-2");
      client.emit("plug-new", oldPlug);
      client.emit("plug-new", newPlug);
      await setManualAsync(outputList, "1", 100);
      oldPlug.setPowerState.callsFake(async (isOn: boolean) => {
        oldPlug.emit(isOn ? "power-on" : "power-off");
        return true;
      });
      oldPlug.setPowerState.resetHistory();

      getAllAsyncStub.resolves([{ ...plugOutput, pin: "outlet-2" }]);
      await outputList.regenerateAsync();

      assert.deepEqual(
        oldPlug.setPowerState.args.map(([isOn]) => isOn),
        [false],
      );
      assert.deepEqual(
        newPlug.setPowerState.args.map(([isOn]) => isOn),
        [true],
      );
      assert.equal(outputList.outputs["1"]!.value, 100);
    });

    it("moves the output even when its old plug cannot be turned off", async function () {
      const { outputList, getAllAsyncStub, client, logger } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      const oldPlug = createPlug("outlet-1");
      client.emit("plug-new", oldPlug);
      client.emit("plug-new", createPlug("outlet-2"));
      await setManualAsync(outputList, "1", 100);
      oldPlug.setPowerState.rejects(new Error("unreachable"));

      getAllAsyncStub.resolves([{ ...plugOutput, pin: "outlet-2" }]);
      await outputList.regenerateAsync();

      assert.isTrue(
        logger.error.calledWith(
          "Could not turn off the TPLink Smart Plug that the output moved from",
        ),
      );
      assert.equal(outputList.outputs["1"]!.pin, "outlet-2");
    });

    it("leaves a manual plug on when its output is deleted", async function () {
      const { outputList, getAllAsyncStub, client } = await createListAsync([plugOutput]);
      await using _outputList = outputList;
      const plug = createPlug("outlet-1");
      client.emit("plug-new", plug);
      await setManualAsync(outputList, "1", 100);
      plug.setPowerState.resetHistory();

      getAllAsyncStub.resolves([]);
      await outputList.regenerateAsync();

      assert.isTrue(plug.setPowerState.notCalled);
    });

    it("replaces the output on the next update after a failed disposal", async function () {
      const { outputList, getAllAsyncStub, logger } = await createListAsync([output]);
      await using _outputList = outputList;
      const original = outputList.outputs["1"]!;
      const dispose = sinon.stub(original, Symbol.asyncDispose);
      dispose.onFirstCall().rejects(new Error("stuck"));
      dispose.callThrough();

      getAllAsyncStub.resolves([{ ...output, pin: "5" }]);
      await outputList.regenerateAsync();
      assert.isTrue(logger.error.calledWith("Could not replace output"));
      assert.strictEqual(outputList.outputs["1"], original);

      await outputList.regenerateAsync();
      assert.isTrue(dispose.calledTwice);
      assert.equal(outputList.outputs["1"]!.pin, "5");
    });
  });

  describe("regenerateAsync", function () {
    const output: OutputConfiguration = {
      id: 1,
      model: Models.PCA9685,
      subcontrollerId: null,
      address: "0x40",
      name: "lamp",
      pin: "0",
      deviceZoneId: null,
      parentOutputId: null,
      isPwm: true,
      isInvertedPwm: false,
      color: "red",
      automationTimeout: 30,
      failsafeValue: 0,
    };
    const otherOutput: OutputConfiguration = { ...output, id: 2, name: "fan", pin: "1" };
    const group: OutputConfiguration = {
      ...output,
      id: 3,
      model: Models.OUTPUT_GROUP,
      address: "",
      name: "group",
      pin: "",
      isPwm: false,
    };

    async function createListAsync(rows: OutputConfiguration[]) {
      const getAllAsyncStub = sinon.stub(mockOutputsRepo, "getAllAsync").resolves(rows);
      const logger = {
        info: sinon.spy(),
        warn: () => {},
        error: sinon.spy(),
        debug: () => {},
        verbose: () => {},
        startTimer: () => ({ done: () => {} }) as winston.Profiler,
      };
      const outputList = await OutputList.createInstanceAsync(
        new MemoryEventBus(logger as unknown as winston.Logger),
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        sinon.createStubInstance(ESP32ConnectionRegistry),
        5,
        5,
        5,
        logger as unknown as winston.Logger,
      );
      return { outputList, getAllAsyncStub, logger };
    }

    it("creates an output once when two updates are requested together", async function () {
      const { outputList, getAllAsyncStub } = await createListAsync([]);
      await using _outputList = outputList;
      const create = sinon.spy(PCA9685Output, "createInstanceAsync");
      getAllAsyncStub.resolves([output]);

      await Promise.all([outputList.regenerateAsync(), outputList.regenerateAsync()]);

      assert.equal(create.callCount, 1);
    });

    it("applies a change saved while an update is running", async function () {
      const { outputList, getAllAsyncStub } = await createListAsync([output]);
      await using _outputList = outputList;
      let finishRead!: (rows: OutputConfiguration[]) => void;
      getAllAsyncStub.onSecondCall().returns(
        new Promise((resolve) => {
          finishRead = resolve;
        }),
      );
      const first = outputList.regenerateAsync();
      await new Promise((resolve) => setImmediate(resolve));

      getAllAsyncStub.resolves([{ ...output, name: "renamed" }]);
      const second = outputList.regenerateAsync();
      finishRead([output]);
      await Promise.all([first, second]);

      assert.equal(outputList.outputs["1"]!.name, "renamed");
    });

    it("keeps an output whose group cannot be built, and adds it once the group is", async function () {
      const lastState = sinon
        .stub(mockOutputsRepo, "getLastOutputStateAsync")
        .callsFake(async (id) => {
          if (id === group.id) {
            throw new Error("connection lost");
          }
          return [];
        });
      const child = { ...output, parentOutputId: group.id };
      const { outputList, logger } = await createListAsync([child, group]);
      await using _outputList = outputList;

      assert.isTrue(logger.error.calledWith("Could not build output"));
      assert.hasAllKeys(outputList.outputs, ["1"]);

      lastState.resolves([]);
      await outputList.regenerateAsync();

      assert.deepEqual((outputList.outputs["3"] as OutputGroup).getChildren(), [
        outputList.outputs["1"]!,
      ]);
    });

    describe("with groups saved inside other groups", function () {
      const child = { ...output, parentOutputId: group.id };
      const groupIn = (id: number, parentOutputId: number | null): OutputConfiguration => ({
        ...group,
        id,
        parentOutputId,
      });
      const parentsOf = (outputList: OutputList) =>
        Object.fromEntries(
          Object.values(outputList.outputData).map(({ id, parentOutputId }) => [
            id,
            parentOutputId,
          ]),
        );

      beforeEach(() => {
        stubSetDutyCycle();
      });

      for (const { name, groups, ignored } of [
        {
          name: "a group in another group",
          groups: [groupIn(3, 4), groupIn(4, null)],
          ignored: 1,
        },
        {
          name: "a group in a group in another group",
          groups: [groupIn(3, 4), groupIn(4, 5), groupIn(5, null)],
          ignored: 2,
        },
        {
          name: "a group in a group that does not exist",
          groups: [groupIn(3, 9)],
          ignored: 1,
        },
        { name: "a group in itself", groups: [groupIn(3, 3)], ignored: 1 },
        {
          name: "two groups in each other",
          groups: [groupIn(4, 3), groupIn(3, 4)],
          ignored: 2,
        },
      ]) {
        it(`starts and controls the outputs of ${name}`, async function () {
          const { outputList, logger } = await createListAsync([child, ...groups]);
          await using _outputList = outputList;

          assert.deepEqual(parentsOf(outputList), {
            1: 3,
            ...Object.fromEntries(groups.map(({ id }) => [id, null])),
          });
          assert.equal(
            logger.error.withArgs("Ignoring the parent of an output group that is in another group")
              .callCount,
            ignored,
          );
          await outputList.updateDataStoresAsync();
          await outputList.updateControlModeAsync("3", ControlMode.manual);
          await outputList.setAndExecuteStateAsync("3", {
            controlMode: ControlMode.manual,
            value: 100,
            logTime: new Date(),
          });
          assert.equal(outputList.outputs["1"]!.value, 100);
        });
      }

      it("leaves the inner group's outputs alone when the outer group changes", async function () {
        const { outputList } = await createListAsync([child, groupIn(3, 4), groupIn(4, null)]);
        await using _outputList = outputList;

        await outputList.updateControlModeAsync("4", ControlMode.manual);
        await outputList.setAndExecuteStateAsync("4", {
          controlMode: ControlMode.manual,
          value: 100,
          logTime: new Date(),
        });

        assert.isEmpty((outputList.outputs["4"] as OutputGroup).getChildren());
        assert.equal(outputList.outputs["1"]!.controlMode, ControlMode.automatic);
        assert.equal(outputList.outputs["1"]!.value, 0);
      });

      it("keeps running when they are saved while it runs, and when they are cleared", async function () {
        const { outputList, getAllAsyncStub, logger } = await createListAsync([
          child,
          groupIn(3, null),
          groupIn(4, null),
        ]);
        await using _outputList = outputList;

        for (const parentOutputId of [4, null]) {
          getAllAsyncStub.resolves([child, groupIn(3, parentOutputId), groupIn(4, null)]);
          await outputList.regenerateAsync();

          assert.deepEqual(parentsOf(outputList), { 1: 3, 3: null, 4: null });
          assert.deepEqual((outputList.outputs["3"] as OutputGroup).getChildren(), [
            outputList.outputs["1"]!,
          ]);
        }
        assert.isFalse(logger.error.calledWith("Could not update output"));
        assert.isFalse(logger.error.calledWith("Could not add output to its group"));
      });

      it("keeps a running group out of other groups when its model changes", async function () {
        const { outputList, getAllAsyncStub } = await createListAsync([
          child,
          groupIn(3, null),
          groupIn(4, null),
        ]);
        await using _outputList = outputList;

        getAllAsyncStub.resolves([
          child,
          { ...groupIn(3, 4), model: Models.PCA9685, address: "0x40" },
          groupIn(4, null),
        ]);
        await outputList.regenerateAsync();

        assert.deepEqual(parentsOf(outputList), { 1: 3, 3: null, 4: null });
        assert.isEmpty((outputList.outputs["4"] as OutputGroup).getChildren());
      });
    });

    it("updates the other outputs when one cannot be updated", async function () {
      const { outputList, getAllAsyncStub, logger } = await createListAsync([output, otherOutput]);
      await using _outputList = outputList;
      sinon.stub(outputList.outputs["1"]!, "updateName").throws(new Error("stuck"));

      getAllAsyncStub.resolves([
        { ...output, name: "new lamp" },
        { ...otherOutput, name: "new fan" },
      ]);
      await outputList.regenerateAsync();

      assert.isTrue(logger.error.calledWith("Could not update output"));
      assert.equal(outputList.outputs["2"]!.name, "new fan");
    });

    it("applies later changes after a write to a PCA9685 fails", async function () {
      const { outputList, getAllAsyncStub, logger } = await createListAsync([output, group]);
      await using _outputList = outputList;
      sinon
        .stub(Pca9685Driver.prototype, "setDutyCycle")
        .callsFake((_channel, _dutyCycle, _onStep, callback) =>
          callback?.(new Error("I2C write failed")),
        );
      const manualOn = { value: 100, controlMode: ControlMode.manual } as OutputModeState;
      await outputList.outputs["3"]!.setStateAsync(manualOn);
      await outputList.outputs["3"]!.updateControlModeAsync(ControlMode.manual);

      getAllAsyncStub.resolves([{ ...output, parentOutputId: group.id }, group]);
      await outputList.regenerateAsync();
      getAllAsyncStub.resolves([{ ...output, parentOutputId: group.id, name: "renamed" }, group]);
      await outputList.regenerateAsync();

      assert.isTrue(logger.error.calledWith("Error executing state for output"));
      assert.equal(outputList.outputs["1"]!.name, "renamed");
    });

    it("logs an error when an output cannot join its group", async function () {
      const { outputList, getAllAsyncStub, logger } = await createListAsync([group]);
      await using _outputList = outputList;
      sinon
        .stub(outputList.outputs["3"] as OutputGroup, "setOutputAsync")
        .rejects(new Error("connection lost"));

      getAllAsyncStub.resolves([{ ...output, parentOutputId: group.id }, group]);
      await outputList.regenerateAsync();

      assert.isTrue(logger.error.calledWith("Could not add output to its group"));
      assert.exists(outputList.outputs["1"]);
    });

    it("ignores inversion while an output is not PWM", async function () {
      const relay = { ...output, isPwm: false, isInvertedPwm: true };
      const { outputList, getAllAsyncStub } = await createListAsync([relay]);
      await using _outputList = outputList;
      assert.isFalse(outputList.outputs["1"]!.isInvertedPwm);

      await outputList.regenerateAsync();
      assert.isFalse(outputList.outputs["1"]!.isInvertedPwm);

      getAllAsyncStub.resolves([{ ...relay, isPwm: true }]);
      await outputList.regenerateAsync();
      assert.isTrue(outputList.outputs["1"]!.isInvertedPwm);
    });

    it("logs no changes for a PWM group that has none", async function () {
      const { outputList, logger } = await createListAsync([
        { ...output, parentOutputId: group.id },
        group,
      ]);
      await using _outputList = outputList;
      assert.isTrue(outputList.outputs["3"]!.isPwm);
      logger.info.resetHistory();

      await outputList.regenerateAsync();

      assert.isTrue(logger.info.notCalled);
      assert.isTrue(outputList.outputs["3"]!.isPwm);
    });
  });

  describe("failsafe value", function () {
    it("updates the failsafe value when it, isPwm or isInvertedPwm changes", async function () {
      const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
      sinon.createStubInstance(Pca9685Driver);
      const output: OutputConfiguration = {
        id: 1,
        model: Models.PCA9685,
        subcontrollerId: null,
        address: "0x40",
        name: "test output 1",
        pin: "0",
        deviceZoneId: null,
        parentOutputId: null,
        isPwm: true,
        isInvertedPwm: false,
        color: "red",
        automationTimeout: 30,
        failsafeValue: 0,
      };
      const getAllAsyncStub = sinon.stub(mockOutputsRepo, "getAllAsync").resolves([output]);
      const logger = {
        info: () => {},
        error: () => {},
        warn: () => {},
        debug: () => {},
        verbose: () => {},
        startTimer: () => ({ done: () => {} }) as winston.Profiler,
      } as unknown as winston.Logger;
      await using outputList = await OutputList.createInstanceAsync(
        new MemoryEventBus(logger),
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        esp32Connections,
        5,
        5,
        5,
        logger,
      );
      const updateFailsafeValue = sinon.spy(outputList.outputs["1"]!, "updateFailsafeValue");

      await outputList.regenerateAsync();
      assert.isTrue(updateFailsafeValue.notCalled);

      getAllAsyncStub.resolves([{ ...output, failsafeValue: null }]);
      await outputList.regenerateAsync();
      assert.deepEqual(updateFailsafeValue.args, [[null]]);
      assert.isNull(outputList.outputs["1"]!.failsafeValue);

      getAllAsyncStub.resolves([{ ...output, failsafeValue: null, isInvertedPwm: true }]);
      await outputList.regenerateAsync();
      assert.deepEqual(updateFailsafeValue.args, [[null], [null]]);

      getAllAsyncStub.resolves([{ ...output, failsafeValue: null, isPwm: false }]);
      await outputList.regenerateAsync();
      assert.equal(updateFailsafeValue.callCount, 3);
    });
  });

  describe("outputData", function () {
    it("should return output data (no functions)", async function () {
      const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
      sinon.createStubInstance(Pca9685Driver);

      sinon.stub(mockOutputsRepo, "getAllAsync").resolves([
        {
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 1",
          pin: "0",
          isPwm: true,
          isInvertedPwm: false,
        } as OutputConfiguration,
      ]);
      sinon.stub(winston, "createLogger").callsFake(
        () =>
          ({
            info: () => {},
            error: () => {},
            warn: () => {},
            debug: () => {},
            startTimer: () => ({ done: () => {} }) as winston.Profiler,
          }) as unknown as winston.Logger,
      );
      const logger = winston.createLogger();
      const eventBus = new MemoryEventBus(logger);

      await using outputList = await OutputList.createInstanceAsync(
        eventBus,
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        esp32Connections,
        5,
        5,
        5,
        logger,
      );

      const outputData = outputList.outputData;

      assert.equal(outputData["1"]!["name"], "test output 1");
      assert.equal(outputData["1"]!["pin"], "0");
      assert.equal(outputData["1"]!["isPwm"], true);
      assert.equal(outputData["1"]!["isInvertedPwm"], false);
      assert.exists(outputList.outputs["1"]!["outputsRepository"]);
    });
  });

  describe("dispose", function () {
    it("should dispose of all outputs", async function () {
      const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
      sinon.createStubInstance(Pca9685Driver);

      sinon.stub(Pca9685Driver.prototype, "dispose").callsFake(() => {});
      sinon.stub(mockOutputsRepo, "getAllAsync").resolves([
        {
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 1",
          pin: "0",
          isPwm: true,
          isInvertedPwm: false,
          color: "pink",
        } as OutputConfiguration,
        {
          id: 2,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 2",
          pin: "1",
          isPwm: false,
          isInvertedPwm: false,
        } as OutputConfiguration,
        {
          id: 3,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 3",
          pin: "2",
          isPwm: true,
          isInvertedPwm: true,
          color: "red",
        } as OutputConfiguration,
        {
          id: 4,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 4",
          pin: "3",
          isPwm: false,
          isInvertedPwm: true,
        } as OutputConfiguration,
      ]);
      sinon.stub(winston, "createLogger").callsFake(
        () =>
          ({
            info: () => {},
            error: () => {},
            warn: () => {},
            debug: () => {},
            startTimer: () => ({ done: () => {} }) as winston.Profiler,
          }) as unknown as winston.Logger,
      );
      const logger = winston.createLogger();
      const eventBus = new MemoryEventBus(logger);
      await using outputList = await OutputList.createInstanceAsync(
        eventBus,
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        esp32Connections,
        5,
        5,
        5,
        logger,
      );

      await outputList[Symbol.asyncDispose]();
      assert.isEmpty(outputList.outputs);
    });
  });

  describe("updateDataStoresAsync", function () {
    it("resolves once every output has written its state", async function () {
      const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
      sinon.createStubInstance(Pca9685Driver);
      sinon.stub(mockOutputsRepo, "getAllAsync").resolves([
        {
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "one",
          pin: "0",
        } as OutputConfiguration,
        {
          id: 2,
          model: Models.PCA9685,
          address: "0x40",
          name: "two",
          pin: "1",
        } as OutputConfiguration,
      ]);
      const logger = {
        info: () => {},
        error: () => {},
        warn: () => {},
        debug: () => {},
        startTimer: () => ({ done: () => {} }),
      } as unknown as winston.Logger;
      await using outputList = await OutputList.createInstanceAsync(
        new MemoryEventBus(logger),
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        esp32Connections,
        5,
        5,
        5,
        logger,
      );
      const writes = Object.values(outputList.outputs).map((output) => {
        let finish!: () => void;
        sinon.stub(output, "updateDataStoresAsync").returns(
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
        );
        return () => finish();
      });
      let done = false;

      const update = outputList.updateDataStoresAsync().then(() => {
        done = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      assert.isFalse(done);
      writes[0]!();
      await new Promise((resolve) => setImmediate(resolve));
      assert.isFalse(done);
      writes[1]!();
      await update;

      assert.isTrue(done);
    });

    it("saves every output and then throws when one of them fails", async function () {
      const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
      sinon.createStubInstance(Pca9685Driver);
      sinon.stub(mockOutputsRepo, "getAllAsync").resolves([
        {
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "one",
          pin: "0",
        } as OutputConfiguration,
        {
          id: 2,
          model: Models.PCA9685,
          address: "0x40",
          name: "two",
          pin: "1",
        } as OutputConfiguration,
      ]);
      const logger = {
        info: () => {},
        error: () => {},
        warn: () => {},
        debug: () => {},
        startTimer: () => ({ done: () => {} }),
      } as unknown as winston.Logger;
      await using outputList = await OutputList.createInstanceAsync(
        new MemoryEventBus(logger),
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        esp32Connections,
        5,
        5,
        5,
        logger,
      );
      const [failing, working] = Object.values(outputList.outputs);
      const failure = new Error("connection lost");
      sinon.stub(failing!, "updateDataStoresAsync").rejects(failure);
      const workingUpdate = sinon.stub(working!, "updateDataStoresAsync").resolves();

      let thrown: unknown;
      try {
        await outputList.updateDataStoresAsync();
      } catch (error) {
        thrown = error;
      }

      assert.instanceOf(thrown, Error);
      assert.include(thrown.message, "1 of 2 failed");
      assert.equal(thrown.cause, failure);
      assert.isTrue(workingUpdate.calledOnce);
    });
  });

  it("ends every output's power minute before it stores any of them", async function () {
    sinon.stub(mockOutputsRepo, "getAllAsync").resolves([
      {
        id: 1,
        model: Models.PCA9685,
        address: "0x40",
        name: "one",
        pin: "0",
      } as OutputConfiguration,
      {
        id: 2,
        model: Models.PCA9685,
        address: "0x40",
        name: "two",
        pin: "1",
      } as OutputConfiguration,
    ]);
    const logger = winston.createLogger({ silent: true });
    await using outputList = await OutputList.createInstanceAsync(
      new MemoryEventBus(logger),
      mockOutputsRepo,
      mockOutputActionsRepo,
      mockSubcontrollersRepo,
      sinon.createStubInstance(ESP32ConnectionRegistry),
      5,
      5,
      5,
      logger,
    );
    const calls: string[] = [];
    for (const output of Object.values(outputList.outputs)) {
      sinon.stub(output, "closePowerMinute").callsFake(() => void calls.push("close"));
      sinon.stub(output, "updateDataStoresAsync").callsFake(async () => void calls.push("store"));
    }

    await outputList.updateDataStoresAsync();

    assert.deepEqual(calls, ["close", "close", "store", "store"]);
  });

  describe("updatePowerAsync", function () {
    it("reads every kind of device, despite a failure", async function () {
      const logger = winston.createLogger({ silent: true });
      sinon.stub(Client.prototype, "startDiscovery").returnsThis();
      sinon.stub(mockOutputsRepo, "getAllAsync").resolves([]);
      await using outputList = await OutputList.createInstanceAsync(
        new MemoryEventBus(logger),
        mockOutputsRepo,
        mockOutputActionsRepo,
        mockSubcontrollersRepo,
        sinon.createStubInstance(ESP32ConnectionRegistry),
        5,
        5,
        5,
        logger,
      );
      const failure = new Error("read failed");
      const plugs = sinon.stub(TPLinkSmartPlugs.prototype, "updatePowerAsync").rejects(failure);
      const boards = sinon.stub(PCA9685.prototype, "updatePowerAsync").resolves();

      const thrown = await outputList.updatePowerAsync().then(
        () => undefined,
        (error: unknown) => error,
      );

      sinon.assert.calledOnce(plugs);
      sinon.assert.calledOnce(boards);
      assert.equal((thrown as Error).cause, failure);
    });
  });
});
