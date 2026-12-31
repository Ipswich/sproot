import { PCA9685 } from "../PCA9685";
import { ESP32_PCA9685, ESP32_PCA9685Output } from "../ESP32_PCA9685";
import { TPLinkSmartPlugs } from "../TPLinkSmartPlugs";
import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { IOutputBase, ControlMode } from "@sproot/common/outputs/IOutputBase";
import { OutputBase, outputLogFields } from "../base/OutputBase";
import { OutputState } from "../base/OutputState";
import { SDBOutput } from "@sproot/common/database/SDBOutput";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { SDBOutputState } from "@sproot/common/database/SDBOutputState";
import winston from "winston";
import { Models } from "@sproot/common/outputs/Models";
import { ESP32ConnectionRegistry } from "../../esp32/ESP32ConnectionRegistry";
import { OutputGroup } from "../OutputGroup";
import { IEventBus } from "../../eventbus/IEventBus";
import { Events } from "../../eventbus/events/Events";
import { OutputModifiedEvent } from "../../eventbus/events/outputs/OutputModifiedEvent";
import { settleAllAsync } from "../../utils/settleAll";
import { UpdateQueue } from "../../utils/UpdateQueue";

class OutputList implements AsyncDisposable {
  #eventBus: IEventBus;
  #outputsRepository: IOutputsRepository;
  #outputActionsRepository: IOutputActionsRepository;
  #subcontrollersRepository: ISubcontrollersRepository;
  #PCA9685: PCA9685;
  #ESP32_PCA9685: ESP32_PCA9685;
  #TPLinkSmartPlugs: TPLinkSmartPlugs;
  #outputs: Record<string, OutputBase> = {};
  #logger: winston.Logger;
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
    this.#PCA9685 = new PCA9685(
      this.#eventBus,
      this.#outputsRepository,
      this.#outputActionsRepository,
      this.#subcontrollersRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      undefined,
      this.#logger,
    );
    this.#ESP32_PCA9685 = new ESP32_PCA9685(
      this.#eventBus,
      this.#outputsRepository,
      this.#outputActionsRepository,
      this.#subcontrollersRepository,
      esp32Connections,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      undefined,
      this.#logger,
    );
    this.#TPLinkSmartPlugs = new TPLinkSmartPlugs(
      this.#eventBus,
      this.#outputsRepository,
      this.#outputActionsRepository,
      this.#subcontrollersRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      this.#logger,
    );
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

  async setAndExecuteStateAsync(outputId: string, newState: SDBOutputState): Promise<void> {
    await this.#outputs[outputId]?.setAndExecuteStateAsync(newState);
  }

  async setStateAsync(outputId: string, newState: SDBOutputState): Promise<void> {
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
    switch (model) {
      case Models.PCA9685:
        return this.#PCA9685.getAvailableDevices(address, filterUsed);
      case Models.ESP32_PCA9685:
        return this.#ESP32_PCA9685.getAvailableDevices(address, filterUsed, subcontrollerId);
      case Models.TPLINK_SMART_PLUG:
        return this.#TPLinkSmartPlugs.getAvailableDevices(address, filterUsed);
      default:
        return [];
    }
  }

  async [Symbol.asyncDispose](): Promise<void> {
    this.#listenerCleanupFunction();
    await this.#updates.closeAsync();
    this.#logger.debug("Disposing of system OutputList");
    for (const key in this.#outputs) {
      try {
        await this.#deleteOutputAsync(this.#outputs[key]!);
      } catch (err) {
        this.#logger.error("Could not delete output", { ...this.#outputs[key]?.logFields, err });
      }
    }
    this.#outputs = {};
    await this.#TPLinkSmartPlugs[Symbol.asyncDispose]();
    await this.#ESP32_PCA9685[Symbol.asyncDispose]();
    await this.#PCA9685[Symbol.asyncDispose]();
  }

  /** Resolves once every change saved before the call is applied. */
  async regenerateAsync(): Promise<this> {
    await this.#updates.requestAsync();
    return this;
  }

  async #updateOutputsAsync(): Promise<void> {
    let outputListChanges = false;
    const profiler = this.#logger.startTimer();
    const outputsFromDatabase = await this.#outputsRepository.getAllAsync();
    const subcontrollersFromDatabase = await this.#subcontrollersRepository.getAllAsync();

    // Removals come first, so that turning an old device off cannot undo what a new output has sent to it.
    const replacedStates = new Map<number, OutputState>();
    for (const output of Object.values(this.#outputs)) {
      const saved = outputsFromDatabase.find((row) => row.id === output.id);
      if (!saved) {
        this.#logger.info(`Deleting output {model: ${output.model}, id: ${output.id}}`);
        try {
          await this.#removeOutputAsync(output);
          outputListChanges = true;
        } catch (err) {
          this.#logger.error("Could not delete output", { ...output.logFields, err });
        }
      } else if (this.#needsReplacement(output, saved)) {
        this.#logger.info(`Replacing output {model: ${output.model}, id: ${output.id}}`);
        const state = output.state;
        try {
          await this.#releaseOutputAsync(output);
          replacedStates.set(output.id, state);
        } catch (err) {
          this.#logger.error("Could not replace output", { ...output.logFields, err });
        }
      }
    }

    const newOutputs: SDBOutput[] = [];
    for (const saved of outputsFromDatabase) {
      const output = this.#outputs[saved.id];
      if (!output) {
        newOutputs.push(saved);
      } else if (!this.#needsReplacement(output, saved)) {
        try {
          if (await this.#applyChangesAsync(output, saved, subcontrollersFromDatabase)) {
            outputListChanges = true;
          }
        } catch (err) {
          this.#logger.error("Could not update output", { ...output.logFields, err });
          outputListChanges = true;
        }
      }
    }

    await Promise.all(
      newOutputs.map(async (saved) => {
        this.#logger.info(`Creating output {model: ${saved.model}, id: ${saved.id}}`);
        outputListChanges = true;
        try {
          await this.#createOutputAsync(saved);
          const replacedState = replacedStates.get(saved.id);
          if (replacedState) {
            await this.#outputs[saved.id]?.takeOverStateAsync(replacedState);
          }
        } catch (err) {
          this.#logger.error("Could not build output", { ...outputLogFields(saved), err });
        }
      }),
    );

    // Runs after every creation, so that a new group exists before its children join it.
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

    if (outputListChanges) {
      for (const output of Object.values(this.#outputs)) {
        if (output instanceof OutputGroup) {
          output.updateShouldBePwmAsync();
        }
      }
    }

    profiler.done({
      message: "OutputList regenerate time",
      level: "debug",
    });
  }

  /**
   * An instance is tied to one device, so a change to what identifies the device needs a new instance. A group has
   * no device, and its children refer to it as their parent, so it is never replaced.
   */
  #needsReplacement(output: OutputBase, saved: SDBOutput): boolean {
    return (
      !(output instanceof OutputGroup) &&
      (output.model !== saved.model ||
        output.address !== saved.address ||
        output.pin !== saved.pin ||
        output.subcontrollerId != saved.subcontrollerId)
    );
  }

  /** Applies the saved settings to a running output, and returns whether any of them had changed. */
  async #applyChangesAsync(
    output: OutputBase,
    saved: SDBOutput,
    subcontrollers: SDBSubcontroller[],
  ): Promise<boolean> {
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
    // The value the device applies depends on whether the output is PWM and inverted.
    if (
      failsafeValueChanged ||
      changeList.includes("Is Pwm") ||
      changeList.includes("Is Inverted Pwm")
    ) {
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

    if (output.parentOutputId != saved.parentOutputId) {
      changeList.push("Parent Output");
      await this.#findGroup(output.parentOutputId)?.removeOutputAsync(output.id);
      output.updateParentOutputId(saved.parentOutputId);
      await this.#findGroup(saved.parentOutputId)?.setOutputAsync(output);
    }

    if (changeList.length > 0) {
      this.#logger.info(
        `Updating output { model: ${output.model}, id: ${output.id} }. Changes: ${changeList.join(", ")}`,
      );
    }
    return changeList.length > 0;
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
    const outputsByAddress: Record<string, OutputBase[]> = {};
    for (const output of Object.values(this.#outputs)) {
      (outputsByAddress[output.address] ??= []).push(output);
    }
    await settleAllAsync(
      Object.values(outputsByAddress).map(async (outputs) => {
        for (const output of outputs) {
          await output.updatePowerAsync();
        }
      }),
      "Could not read the power of every output",
    );
  }

  async addOutputAsync(output: Omit<SDBOutput, "id">): Promise<number> {
    const newOutputId = await this.#outputsRepository.addAsync(output);
    await this.#eventBus.publishAsync(new OutputModifiedEvent({}));
    return newOutputId;
  }

  async updateOutputAsync(output: SDBOutput): Promise<void> {
    await this.#outputsRepository.updateAsync(output);
    await this.#eventBus.publishAsync(new OutputModifiedEvent({}));
  }

  async deleteOutputAsync(outputId: number): Promise<void> {
    await this.#outputsRepository.deleteAsync(outputId);
    await this.#eventBus.publishAsync(new OutputModifiedEvent({}));
  }

  async #createOutputAsync(output: SDBOutput): Promise<void> {
    let newOutput: OutputBase | undefined;
    switch (output.model.toLowerCase()) {
      case Models.PCA9685.toLowerCase(): {
        newOutput = await this.#PCA9685.createOutputAsync(output);
        break;
      }
      case Models.ESP32_PCA9685.toLowerCase(): {
        newOutput = await this.#ESP32_PCA9685.createOutputAsync(output);
        break;
      }
      case Models.TPLINK_SMART_PLUG.toLowerCase(): {
        newOutput = await this.#TPLinkSmartPlugs.createOutputAsync(output);
        break;
      }
      case Models.OUTPUT_GROUP.toLowerCase(): {
        newOutput = await OutputGroup.createInstanceAsync(
          output,
          this.#eventBus,
          this.#outputsRepository,
          this.#outputActionsRepository,
          this.maxCacheSize,
          this.initialCacheLookback,
          this.cacheBucketMinutes,
          this.#logger,
        );
        break;
      }
      default:
        throw new OutputListError(`Unrecognized output model ${output.model}`);
    }
    if (newOutput) {
      this.#outputs[output.id] = newOutput;
    }
  }

  /** Removes an output from its group, if it has one, and then disposes of it. */
  async #removeOutputAsync(output: OutputBase): Promise<void> {
    await this.#findGroup(output.parentOutputId)?.removeOutputAsync(output.id);
    await this.#deleteOutputAsync(output);
  }

  /** Turns an output's device off and disposes of it, leaving its group's value as it is for the replacement. */
  async #releaseOutputAsync(output: OutputBase): Promise<void> {
    this.#findGroup(output.parentOutputId)?.detachOutput(output.id);
    await output.turnOffBeforeMoveAsync();
    await this.#deleteOutputAsync(output);
  }

  async #deleteOutputAsync(output: OutputBase): Promise<void> {
    switch (output.model.toLowerCase()) {
      case Models.PCA9685.toLowerCase(): {
        await this.#PCA9685.disposeOutputAsync(output);
        break;
      }
      case Models.ESP32_PCA9685.toLowerCase(): {
        await this.#ESP32_PCA9685.disposeOutputAsync(output);
        break;
      }
      case Models.TPLINK_SMART_PLUG.toLowerCase(): {
        await this.#TPLinkSmartPlugs.disposeOutputAsync(output);
        break;
      }
      case Models.OUTPUT_GROUP.toLowerCase(): {
        await output[Symbol.asyncDispose]();
        break;
      }
      default: {
        if (this.#outputs[output.id] !== undefined) {
          await this.#outputs[output.id]![Symbol.asyncDispose]();
        }
      }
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
