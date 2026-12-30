import { OutputList } from "../OutputList";
import { SDBOutput } from "@sproot/common/database/SDBOutput";
import type { IOutputsRepository } from "../../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { DeviceDataQueryRow } from "@sproot/common/api/v2/QueryTypes";
import { EventEmitter } from "events";
import { Pca9685Driver } from "pca9685";
import { Client } from "tplink-smarthome-api";
import { ControlMode } from "@sproot/common/outputs/IOutputBase";
import { SDBOutputState } from "@sproot/common/database/SDBOutputState";

import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { Models } from "@sproot/common/outputs/Models";
import { ESP32ConnectionRegistry } from "../../../esp32/ESP32ConnectionRegistry";
import { OutputGroup } from "../../OutputGroup";
import { PCA9685Output } from "../../PCA9685";
import { MemoryEventBus } from "../../../eventbus/MemoryEventBus";
import { OutputCondition } from "../../../automation/conditions/OutputCondition";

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
        } as SDBOutput,
        {
          id: 2,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 2",
          color: "lime",
          pin: "1",
          isPwm: false,
          isInvertedPwm: false,
        } as SDBOutput,
        {
          id: 3,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 3",
          color: "green",
          pin: "2",
          isPwm: true,
          isInvertedPwm: true,
        } as SDBOutput,
        {
          id: 4,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 4",
          pin: "3",
          isPwm: false,
          isInvertedPwm: true,
        } as SDBOutput,
        {
          id: 5,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 5",
          pin: "4",
          parentOutputId: 6,
          isPwm: true,
          isInvertedPwm: true,
        } as SDBOutput,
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
        } as SDBOutput,
        {
          id: 7,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 6",
          pin: "5",
          parentOutputId: 6,
          isPwm: false,
          isInvertedPwm: true,
        } as SDBOutput,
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
        } as SDBOutput,
        {
          id: 5,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 5",
          pin: "4",
          isPwm: true,
          isInvertedPwm: true,
        } as SDBOutput,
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
        } as SDBOutput,
        {
          id: 7,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 6",
          pin: "5",
          parentOutputId: 6,
          isPwm: false,
          isInvertedPwm: true,
        } as SDBOutput,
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
    const hosted: SDBOutput = {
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
    const group: SDBOutput = {
      ...hosted,
      id: 2,
      model: Models.OUTPUT_GROUP,
      subcontrollerId: null,
      address: "",
      name: "group",
      pin: "",
      parentOutputId: null,
    };
    const local: SDBOutput = { ...hosted, model: Models.PCA9685, subcontrollerId: null };

    async function createListAsync() {
      const getAllAsyncStub = sinon
        .stub(mockOutputsRepo, "getAllAsync")
        .resolves([{ ...hosted }, { ...group }]);
      sinon
        .stub(mockSubcontrollersRepo, "getAllAsync")
        .resolves([{ id: 7, name: "shed", hostName: "shed.local" } as SDBSubcontroller]);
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
    const output: SDBOutput = {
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
    const hosted: SDBOutput = { ...output, model: Models.ESP32_PCA9685, subcontrollerId: 7 };
    const plugOutput: SDBOutput = {
      ...output,
      model: Models.TPLINK_SMART_PLUG,
      address: "192.0.2.1",
      pin: "outlet-1",
      isPwm: false,
    };
    const group: SDBOutput = {
      ...output,
      id: 2,
      model: Models.OUTPUT_GROUP,
      address: "",
      name: "group",
      pin: "",
      isPwm: false,
    };
    const manual = (value: number) =>
      ({ value, controlMode: ControlMode.manual, logTime: "" }) as SDBOutputState;

    async function createListAsync(rows: SDBOutput[]) {
      const discovery = sinon.stub(Client.prototype, "startDiscovery").returnsThis();
      const setDutyCycle = stubSetDutyCycle();
      const getAllAsyncStub = sinon.stub(mockOutputsRepo, "getAllAsync").resolves(rows);
      sinon
        .stub(mockSubcontrollersRepo, "getAllAsync")
        .resolves([
          { id: 7, name: "shed", hostName: "shed.local" } as SDBSubcontroller,
          { id: 8, name: "barn", hostName: "barn.local" } as SDBSubcontroller,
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
    const output: SDBOutput = {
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
    const otherOutput: SDBOutput = { ...output, id: 2, name: "fan", pin: "1" };
    const group: SDBOutput = {
      ...output,
      id: 3,
      model: Models.OUTPUT_GROUP,
      address: "",
      name: "group",
      pin: "",
      isPwm: false,
    };

    async function createListAsync(rows: SDBOutput[]) {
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
      let finishRead!: (rows: SDBOutput[]) => void;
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
      const manualOn = { value: 100, controlMode: ControlMode.manual } as SDBOutputState;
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
      const output: SDBOutput = {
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
        } as SDBOutput,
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
        } as SDBOutput,
        {
          id: 2,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 2",
          pin: "1",
          isPwm: false,
          isInvertedPwm: false,
        } as SDBOutput,
        {
          id: 3,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 3",
          pin: "2",
          isPwm: true,
          isInvertedPwm: true,
          color: "red",
        } as SDBOutput,
        {
          id: 4,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output 4",
          pin: "3",
          isPwm: false,
          isInvertedPwm: true,
        } as SDBOutput,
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
      sinon
        .stub(mockOutputsRepo, "getAllAsync")
        .resolves([
          { id: 1, model: Models.PCA9685, address: "0x40", name: "one", pin: "0" } as SDBOutput,
          { id: 2, model: Models.PCA9685, address: "0x40", name: "two", pin: "1" } as SDBOutput,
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
      sinon
        .stub(mockOutputsRepo, "getAllAsync")
        .resolves([
          { id: 1, model: Models.PCA9685, address: "0x40", name: "one", pin: "0" } as SDBOutput,
          { id: 2, model: Models.PCA9685, address: "0x40", name: "two", pin: "1" } as SDBOutput,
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
    sinon
      .stub(mockOutputsRepo, "getAllAsync")
      .resolves([
        { id: 1, model: Models.PCA9685, address: "0x40", name: "one", pin: "0" } as SDBOutput,
        { id: 2, model: Models.PCA9685, address: "0x40", name: "two", pin: "1" } as SDBOutput,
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
    it("reads outputs at one address in turn, and other addresses despite a failure", async function () {
      const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
      sinon
        .stub(mockOutputsRepo, "getAllAsync")
        .resolves([
          { id: 1, model: Models.PCA9685, address: "0x40", name: "one", pin: "0" } as SDBOutput,
          { id: 2, model: Models.PCA9685, address: "0x40", name: "two", pin: "1" } as SDBOutput,
          { id: 3, model: Models.PCA9685, address: "0x41", name: "three", pin: "0" } as SDBOutput,
        ]);
      const logger = winston.createLogger({ silent: true });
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
      let finishFirst!: () => void;
      sinon.stub(outputList.outputs["1"]!, "updatePowerAsync").returns(
        new Promise<void>((resolve) => {
          finishFirst = resolve;
        }),
      );
      const second = sinon.stub(outputList.outputs["2"]!, "updatePowerAsync").resolves();
      const failure = new Error("read failed");
      const third = sinon.stub(outputList.outputs["3"]!, "updatePowerAsync").rejects(failure);

      const update = outputList.updatePowerAsync().then(
        () => undefined,
        (error: unknown) => error,
      );
      await new Promise((resolve) => setImmediate(resolve));
      assert.isTrue(third.calledOnce);
      assert.isTrue(second.notCalled);
      finishFirst();
      const thrown = await update;

      assert.isTrue(second.calledOnce);
      assert.instanceOf(thrown, Error);
      assert.equal((thrown as Error).cause, failure);
    });
  });
});
