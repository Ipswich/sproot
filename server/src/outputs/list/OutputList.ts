import { PCA9685 } from "../PCA9685";
import { ESP32_PCA9685, ESP32_PCA9685Output } from "../ESP32_PCA9685";
import { TPLinkPlug, TPLinkSmartPlugs } from "../TPLinkSmartPlugs";
import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { IOutputBase, ControlMode } from "../base/IOutputBase";
import { OutputBase, outputLogFields } from "../base/OutputBase";
import { MultiOutputBase } from "../base/MultiOutputBase";
import { OutputConfiguration } from "../OutputConfiguration";
import { Subcontroller } from "../../subcontrollers/Subcontroller";
import { OutputModeState } from "../OutputModeState";
import winston from "winston";
import { Models } from "@sproot/common/outputs/Models";
import { ESP32ConnectionRegistry } from "../../esp32/ESP32ConnectionRegistry";
import { OutputGroup } from "../OutputGroup";
import { isInsideOutput } from "../isInsideOutput";
import { IEventBus } from "../../eventbus/IEventBus";
import { Events } from "../../eventbus/events/Events";
import { OutputModifiedEvent } from "../../eventbus/events/outputs/OutputModifiedEvent";
import { detachFromTrace } from "../../telemetry/Spans";
import { settleAllAsync } from "../../utils/settleAll";
import { UpdateQueue } from "../../utils/UpdateQueue";

/** The first wait before a failed replacement is tried again; each later wait doubles, up to the maximum. */
const REPLACE_INITIAL_DELAY_MS = 1000;
const REPLACE_MAX_DELAY_MS = 60000;

class OutputList implements AsyncDisposable {
  #eventBus: IEventBus;
  #outputsRepository: IOutputsRepository;
  #outputActionsRepository: IOutputActionsRepository;
  #subcontrollersRepository: ISubcontrollersRepository;
  #plugs: TPLinkSmartPlugs;
  #devicesByModel: Map<string, MultiOutputBase>;
  #outputs: Record<string, OutputBase> = {};
  #logger: winston.Logger;
  #replacedIds = new Set<number>();
  /** Disposed outputs by id, whose state the new instance has not taken over yet. */
  #replacedOutputs = new Map<number, OutputBase>();
  #retryDelayMs = REPLACE_INITIAL_DELAY_MS;
  #retryTimer: NodeJS.Timeout | undefined;
  #updates = new UpdateQueue(() => this.#updateOutputsAsync());
  maxCacheSize: number;
  initialCacheLookback: number;
  cacheBucketMinutes: number;
  #listenerCleanupFunction: () => void;

  static createInstanceAsync(
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    subcontrollersRepository: ISubcontrollersRepository,
    esp32Connections: ESP32ConnectionRegistry,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ): Promise<OutputList> {
    const outputList = new OutputList(
      eventBus,
      outputsRepository,
      outputActionsRepository,
      subcontrollersRepository,
      esp32Connections,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );
    return outputList.regenerateAsync();
  }

  private constructor(
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    subcontrollersRepository: ISubcontrollersRepository,
    esp32Connections: ESP32ConnectionRegistry,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ) {
    this.#eventBus = eventBus;
    this.#outputsRepository = outputsRepository;
    this.#outputActionsRepository = outputActionsRepository;
    this.#subcontrollersRepository = subcontrollersRepository;
    this.#logger = logger;
    this.#plugs = new TPLinkSmartPlugs(
      eventBus,
      outputsRepository,
      outputActionsRepository,
      subcontrollersRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );
    const esp32Boards = new ESP32_PCA9685(
      eventBus,
      outputsRepository,
      outputActionsRepository,
      subcontrollersRepository,
      esp32Connections,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      undefined,
      logger,
    );
    const boards = new PCA9685(
      eventBus,
      outputsRepository,
      outputActionsRepository,
      subcontrollersRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      undefined,
      logger,
    );
    this.#devicesByModel = new Map<string, MultiOutputBase>([
      [Models.TPLINK_SMART_PLUG, this.#plugs],
      [Models.ESP32_PCA9685, esp32Boards],
      [Models.PCA9685, boards],
    ]);
    this.maxCacheSize = maxCacheSize;
    this.initialCacheLookback = initialCacheLookback;
    this.cacheBucketMinutes = cacheBucketMinutes;

    const outputModifiedListener = async (_event: OutputModifiedEvent) => {
      await this.regenerateAsync();
    };

    const outputModifiedUnsubscribe = this.#eventBus.subscribe(
      Events.OUTPUT_MODIFIED_EVENT,
      outputModifiedListener,
    );

    this.#listenerCleanupFunction = () => {
      outputModifiedUnsubscribe();
    };
  }

  get outputs(): Record<string, OutputBase> {
    return this.#outputs;
  }

  /** True while an output is missing from `outputs` because its new instance is not ready yet. */
  isReplacing(outputId: number): boolean {
    return this.#replacedIds.has(outputId);
  }

  get outputData(): Record<string, IOutputBase> {
    const cleanObject: Record<string, IOutputBase> = {};
    for (const key in this.#outputs) {
      if (this.#outputs[key]) {
        cleanObject[key] = this.#outputs[key]?.outputData;
      }
    }
    return cleanObject;
  }

  async updateControlModeAsync(outputId: string, controlMode: ControlMode): Promise<void> {
    await this.#outputs[outputId]?.updateControlModeAsync(controlMode);
  }

  async setAndExecuteStateAsync(outputId: string, newState: OutputModeState): Promise<void> {
    await this.#outputs[outputId]?.setAndExecuteStateAsync(newState);
  }

  async setStateAsync(outputId: string, newState: OutputModeState): Promise<void> {
    await this.#outputs[outputId]?.setStateAsync(newState);
  }

  async executeOutputStateAsync(outputId?: string) {
    if (outputId) {
      this.#logger.verbose(`Executing output state {outputId: ${outputId}}`);
      return await this.outputs[outputId]?.executeStateAsync();
    }
    this.#logger.verbose(`Executing output state for all outputs`);
    const promises = Object.keys(this.outputs).map((key) => this.outputs[key]?.executeStateAsync());
    await Promise.all(promises);
  }

  async getAvailableDevices(
    model: string,
    address?: string,
    filterUsed?: boolean,
    subcontrollerId?: number,
  ) {
    const devices = this.#devicesByModel.get(model);
    return devices ? devices.getAvailableDevices(address, filterUsed, subcontrollerId) : [];
  }

  async [Symbol.asyncDispose](): Promise<void> {
    this.#listenerCleanupFunction();
    await this.#updates.closeAsync();
    clearTimeout(this.#retryTimer);
    this.#logger.debug("Disposing of system OutputList");
    for (const key in this.#outputs) {
      try {
        await this.#deleteOutputAsync(this.#outputs[key]!);
      } catch (err) {
        this.#logger.error("Could not delete output", { ...this.#outputs[key]?.logFields, err });
      }
    }
    this.#outputs = {};
    for (const devices of this.#devicesByModel.values()) {
      await devices[Symbol.asyncDispose]();
    }
  }

  /** Resolves once every change saved before the call is applied. */
  async regenerateAsync(): Promise<this> {
    await this.#updates.requestAsync();
    return this;
  }

  async #updateOutputsAsync(): Promise<void> {
    const profiler = this.#logger.startTimer();
    const savedOutputs = this.#breakParentLoops(await this.#outputsRepository.getAllAsync());
    const subcontrollers = await this.#subcontrollersRepository.getAllAsync();

    // Removals come first, so that turning an old device off cannot undo what a new output has sent to it.
    try {
      await this.#removeOutdatedOutputsAsync(savedOutputs);
      await this.#updateCurrentOutputsAsync(savedOutputs, subcontrollers);
      await this.#createMissingOutputsAsync(savedOutputs);
    } finally {
      this.#replacedIds.clear();
      this.#scheduleRetry();
    }
    // Joining comes after every creation, so that a new group exists before its children join it.
    await this.#joinGroupsAsync();

    profiler.done({
      message: "OutputList regenerate time",
      level: "debug",
    });
  }

  /**
   * Leaves out the parent of one group in each loop of parents, since a group that contains itself would pass its
   * state on forever. The lowest id is chosen, so that it is the same group every time.
   */
  #breakParentLoops(savedOutputs: OutputConfiguration[]): OutputConfiguration[] {
    const parentIds = new Map(savedOutputs.map(({ id, parentOutputId }) => [id, parentOutputId]));
    for (const output of [...savedOutputs].sort((a, b) => a.id - b.id)) {
      if (isInsideOutput(output.parentOutputId, output.id, (id) => parentIds.get(id))) {
        this.#logger.error(
          "Ignoring the parent of an output group that contains itself",
          outputLogFields(output),
        );
        parentIds.set(output.id, null);
      }
    }
    return savedOutputs.map((output) =>
      parentIds.get(output.id) === output.parentOutputId
        ? output
        : { ...output, parentOutputId: null },
    );
  }

  /** Requests another update while a replaced output still has no new instance. */
  #scheduleRetry(): void {
    clearTimeout(this.#retryTimer);
    if (this.#replacedOutputs.size === 0) {
      this.#retryDelayMs = REPLACE_INITIAL_DELAY_MS;
      return;
    }
    this.#retryTimer = detachFromTrace(() =>
      setTimeout(() => {
        this.regenerateAsync().catch((err) => {
          this.#logger.error("Could not retry replacing outputs", { err });
          this.#scheduleRetry();
        });
      }, this.#retryDelayMs),
    );
    this.#retryTimer.unref();
    this.#retryDelayMs = Math.min(this.#retryDelayMs * 2, REPLACE_MAX_DELAY_MS);
  }

  /** Removes the outputs that were deleted, and those that need a new instance. */
  async #removeOutdatedOutputsAsync(savedOutputs: OutputConfiguration[]): Promise<void> {
    for (const id of this.#replacedOutputs.keys()) {
      if (!savedOutputs.some((row) => row.id === id)) {
        this.#replacedOutputs.delete(id);
      }
    }
    for (const output of Object.values(this.#outputs)) {
      const saved = savedOutputs.find((row) => row.id === output.id);
      if (!saved) {
        this.#logger.info(`Deleting output {model: ${output.model}, id: ${output.id}}`);
        try {
          await this.#removeOutputAsync(output, savedOutputs);
        } catch (err) {
          this.#logger.error("Could not delete output", { ...output.logFields, err });
        }
      } else if (this.#needsReplacement(output, saved)) {
        this.#logger.info(`Replacing output {model: ${output.model}, id: ${output.id}}`);
        try {
          this.#replacedIds.add(output.id);
          await this.#releaseOutputAsync(output, saved, savedOutputs);
          this.#replacedOutputs.set(output.id, output);
        } catch (err) {
          this.#logger.error("Could not replace output", { ...output.logFields, err });
        }
      }
    }
  }

  /** Skips an output that still needs replacement, which is one that could not be disposed of. */
  async #updateCurrentOutputsAsync(
    savedOutputs: OutputConfiguration[],
    subcontrollers: Subcontroller[],
  ): Promise<void> {
    for (const saved of savedOutputs) {
      const output = this.#outputs[saved.id];
      if (!output || this.#needsReplacement(output, saved)) {
        continue;
      }
      try {
        await this.#applyChangesAsync(output, saved, subcontrollers);
      } catch (err) {
        this.#logger.error("Could not update output", { ...output.logFields, err });
      }
    }
  }

  async #createMissingOutputsAsync(savedOutputs: OutputConfiguration[]): Promise<void> {
    const missing = savedOutputs.filter((saved) => !this.#outputs[saved.id]);
    await Promise.all(
      missing.map(async (saved) => {
        this.#logger.info(`Creating output {model: ${saved.model}, id: ${saved.id}}`);
        try {
          const output = await this.#createOutputAsync(saved);
          if (!output) {
            return;
          }
          const replaced = this.#replacedOutputs.get(saved.id);
          try {
            if (replaced) {
              await output.takeOverStateAsync(replaced);
            }
          } finally {
            this.#outputs[saved.id] = output;
            this.#replacedOutputs.delete(saved.id);
            if (replaced) {
              await output.executeStateAsync(true);
            }
          }
        } catch (err) {
          this.#logger.error("Could not build output", { ...outputLogFields(saved), err });
        }
      }),
    );
  }

  async #joinGroupsAsync(): Promise<void> {
    for (const output of Object.values(this.#outputs)) {
      const group = this.#findGroup(output.parentOutputId);
      if (group && !group.outputs[output.id]) {
        try {
          await group.setOutputAsync(output);
        } catch (err) {
          this.#logger.error("Could not add output to its group", { ...output.logFields, err });
        }
      }
    }

    for (const output of Object.values(this.#outputs)) {
      if (output instanceof OutputGroup) {
        output.updateShouldBePwmAsync();
      }
    }
  }

  /**
   * An instance is tied to one device, so a change to what identifies the device needs a new instance. A group has
   * no device, and its children refer to it as their parent, so it is never replaced.
   */
  #needsReplacement(output: OutputBase, saved: OutputConfiguration): boolean {
    return !(output instanceof OutputGroup) && !output.isSameDevice(saved);
  }

  async #applyChangesAsync(
    output: OutputBase,
    saved: OutputConfiguration,
    subcontrollers: Subcontroller[],
  ): Promise<void> {
    const changeList: string[] = [];

    if (output instanceof ESP32_PCA9685Output) {
      const subcontroller = subcontrollers.find((sub) => sub.id == saved.subcontrollerId);
      if (
        subcontroller != null &&
        (output.subcontroller.name != subcontroller.name ||
          output.subcontroller.hostName != subcontroller.hostName)
      ) {
        changeList.push("Subcontroller Details");
        output.subcontroller = subcontroller;
      }
    }

    if (output instanceof TPLinkPlug && output.address !== saved.address) {
      changeList.push("Address");
      this.#plugs.updateAddress(output, saved.address);
    }

    if (output.name != saved.name) {
      changeList.push("Name");
      output.updateName(saved.name);
    }

    // A group takes its PWM setting from its children.
    if (!(output instanceof OutputGroup)) {
      const isPwm = Boolean(saved.isPwm);
      const isInvertedPwm = isPwm && Boolean(saved.isInvertedPwm);
      if (output.isPwm !== isPwm) {
        changeList.push("Is Pwm");
        output.isPwm = isPwm;
      }
      if (output.isInvertedPwm !== isInvertedPwm) {
        changeList.push("Is Inverted Pwm");
        output.isInvertedPwm = isInvertedPwm;
      }
    }

    const failsafeValueChanged = output.failsafeValue !== saved.failsafeValue;
    if (failsafeValueChanged) {
      changeList.push("Failsafe Value");
    }
    // The values the device applies depend on whether the output is PWM and inverted.
    const pwmChanged = changeList.includes("Is Pwm") || changeList.includes("Is Inverted Pwm");
    if (failsafeValueChanged || pwmChanged) {
      output.updateFailsafeValue(saved.failsafeValue);
    }

    if (output.color != saved.color) {
      changeList.push("Color");
      output.updateColor(saved.color);
    }

    if (output.automationTimeout != saved.automationTimeout) {
      changeList.push("Automation Timeout");
      output.updateAutomationTimeout(saved.automationTimeout);
    }

    if (output.deviceZoneId != saved.deviceZoneId) {
      changeList.push("Device Zone");
      output.deviceZoneId = saved.deviceZoneId;
    }

    if (pwmChanged) {
      await output.reapplyStateAsync();
    }

    if (output.parentOutputId != saved.parentOutputId) {
      changeList.push("Parent Output");
      const oldGroup = this.#findGroup(output.parentOutputId);
      // The parent changes first, since leaving the group can fail and an old parent could then complete a loop. It
      // joins its new group in #joinGroupsAsync, once every output has left its old one.
      output.updateParentOutputId(saved.parentOutputId);
      await oldGroup?.removeOutputAsync(output.id);
    }

    if (changeList.length > 0) {
      this.#logger.info(
        `Updating output { model: ${output.model}, id: ${output.id} }. Changes: ${changeList.join(", ")}`,
      );
    }
  }

  /** Undefined when there is no parent, or when its group could not be built. */
  #findGroup(parentOutputId: number | null | undefined): OutputGroup | undefined {
    const parent = parentOutputId ? this.#outputs[parentOutputId] : undefined;
    return parent instanceof OutputGroup ? parent : undefined;
  }

  async updateDataStoresAsync(): Promise<void> {
    // A group sums its children's minutes, so all of them end before any is stored.
    for (const output of Object.values(this.#outputs)) {
      output.closePowerMinute();
    }
    await settleAllAsync(
      Object.values(this.#outputs).map((output) => output.updateDataStoresAsync()),
      "Could not save the state of every output",
    );
  }

  async updatePowerAsync(): Promise<void> {
    await settleAllAsync(
      [...this.#devicesByModel.values()].map((devices) => devices.updatePowerAsync()),
      "Could not read the power of every output",
    );
  }

  async addOutputAsync(output: Omit<OutputConfiguration, "id">): Promise<number> {
    const newOutputId = await this.#outputsRepository.addAsync(output);
    await this.#eventBus.publishAsync(new OutputModifiedEvent({}));
    return newOutputId;
  }

  async updateOutputAsync(output: OutputConfiguration): Promise<void> {
    await this.#outputsRepository.updateAsync(output);
    await this.#eventBus.publishAsync(new OutputModifiedEvent({}));
  }

  async deleteOutputAsync(outputId: number): Promise<void> {
    await this.#outputsRepository.deleteAsync(outputId);
    await this.#eventBus.publishAsync(new OutputModifiedEvent({}));
  }

  async #createOutputAsync(output: OutputConfiguration): Promise<OutputBase | undefined> {
    const model = output.model.toUpperCase();
    if (model === Models.OUTPUT_GROUP) {
      return OutputGroup.createInstanceAsync(
        output,
        this.#eventBus,
        this.#outputsRepository,
        this.#outputActionsRepository,
        this.maxCacheSize,
        this.initialCacheLookback,
        this.cacheBucketMinutes,
        this.#logger,
      );
    }
    const devices = this.#devicesByModel.get(model);
    if (!devices) {
      throw new OutputListError(`Unrecognized output model ${output.model}`);
    }
    return devices.createOutputAsync(output);
  }

  /** Removes an output from its group, if it has one, and then disposes of it. */
  async #removeOutputAsync(output: OutputBase, savedOutputs: OutputConfiguration[]): Promise<void> {
    await this.#findGroup(output.parentOutputId)?.removeOutputAsync(output.id);
    await this.#leaveDeviceAsync(output, savedOutputs);
  }

  /**
   * Turns an output's device off and disposes of it. A group that the replacement returns to keeps its value as it
   * is.
   */
  async #releaseOutputAsync(
    output: OutputBase,
    saved: OutputConfiguration,
    savedOutputs: OutputConfiguration[],
  ): Promise<void> {
    const group = this.#findGroup(output.parentOutputId);
    if (output.parentOutputId == saved.parentOutputId) {
      group?.detachOutput(output.id);
    } else {
      await group?.removeOutputAsync(output.id);
    }
    if (this.#findOutputsStayingOnDevice(output, savedOutputs).length === 0) {
      await output.turnOffBeforeMoveAsync();
    }
    await this.#leaveDeviceAsync(output, savedOutputs);
  }

  /** Disposes of an output, and hands its device to the outputs that still use it, if there are any. */
  async #leaveDeviceAsync(output: OutputBase, savedOutputs: OutputConfiguration[]): Promise<void> {
    const staying = this.#findOutputsStayingOnDevice(output, savedOutputs);
    output.isDeviceShared = staying.length > 0;
    await this.#deleteOutputAsync(output);
    for (const other of staying) {
      await other.resendAsync();
    }
  }

  #findOutputsStayingOnDevice(
    output: OutputBase,
    savedOutputs: OutputConfiguration[],
  ): OutputBase[] {
    if (output instanceof OutputGroup) {
      return [];
    }
    return Object.values(this.#outputs).filter((other) => {
      const saved = savedOutputs.find((row) => row.id === other.id);
      return (
        other !== output &&
        other.isSameDevice(output) &&
        saved !== undefined &&
        !this.#needsReplacement(other, saved)
      );
    });
  }

  async #deleteOutputAsync(output: OutputBase): Promise<void> {
    const devices = this.#devicesByModel.get(output.model.toUpperCase());
    if (devices) {
      await devices.disposeOutputAsync(output);
    } else {
      await output[Symbol.asyncDispose]();
    }
    delete this.#outputs[output.id];
  }
}

class OutputListError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export { OutputList };
