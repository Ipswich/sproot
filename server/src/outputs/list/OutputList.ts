import { PCA9685 } from "../PCA9685";
import { ESP32_PCA9685, ESP32_PCA9685Output } from "../ESP32_PCA9685";
import { TPLinkSmartPlugs } from "../TPLinkSmartPlugs";
import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { IOutputBase, ControlMode } from "@sproot/common/outputs/IOutputBase";
import { OutputBase, outputLogFields } from "../base/OutputBase";
import { SDBOutput } from "@sproot/common/database/SDBOutput";
import { SDBOutputState } from "@sproot/common/database/SDBOutputState";
import winston from "winston";
import { Models } from "@sproot/common/outputs/Models";
import { ESP32ConnectionRegistry } from "../../esp32/ESP32ConnectionRegistry";
import { OutputGroup } from "../OutputGroup";
import { IEventBus } from "../../eventbus/IEventBus";
import { Events } from "../../eventbus/events/Events";
import { OutputModifiedEvent } from "../../eventbus/events/outputs/OutputModifiedEvent";
import { settleAllAsync } from "../../utils/settleAll";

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
  #isUpdating: boolean = false;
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

  async regenerateAsync(): Promise<this> {
    if (this.#isUpdating) {
      this.#logger.warn("OutputList is already updating, skipping regenerateAsync call.");
      return this;
    }
    try {
      let outputListChanges = false;
      const profiler = this.#logger.startTimer();
      const outputsFromDatabase = await this.#outputsRepository.getAllAsync();
      const subcontrollersFromDatabase = await this.#subcontrollersRepository.getAllAsync();

      const promises = [];
      for (const output of outputsFromDatabase) {
        // An output's class follows its model, so a changed model needs a new instance. It is replaced
        // before the update below, because disposal uses the old host. A group keeps its instance,
        // since its children refer to it as their parent.
        const existingOutput = this.#outputs[output.id];
        if (
          existingOutput &&
          existingOutput.model !== output.model &&
          existingOutput.model !== Models.OUTPUT_GROUP
        ) {
          try {
            await this.#removeOutputAsync(existingOutput);
          } catch (err) {
            this.#logger.error("Could not replace output", { ...existingOutput.logFields, err });
          }
        }
        const key = Object.keys(this.#outputs).find((key) => key === output.id.toString());
        //Update if it exists
        if (key) {
          const changeList = [];
          // Check for Subcontroller changes
          if (this.#outputs[key]?.subcontrollerId != output.subcontrollerId) {
            changeList.push("Subcontroller");
            this.#outputs[key]!.subcontrollerId = output.subcontrollerId;
          }

          if (this.#outputs[key] instanceof ESP32_PCA9685Output) {
            const subcontroller = subcontrollersFromDatabase.find(
              (sub) => sub.id == output.subcontrollerId,
            );

            if (subcontroller != null) {
              if (
                this.#outputs[key]?.subcontroller.name != subcontroller?.name ||
                this.#outputs[key]?.subcontroller.hostName != subcontroller?.hostName
              ) {
                changeList.push("Subcontroller Details");
                this.#outputs[key].subcontroller = subcontroller;
              }
            }
          }

          // Check for actual output changes
          if (this.#outputs[key]?.name != output.name) {
            changeList.push("Name");
            // Also updates name in cache
            this.#outputs[key]!.updateName(output.name);
          }

          if (this.#outputs[key]?.isPwm != output.isPwm) {
            changeList.push("Is Pwm");
            this.#outputs[key]!.isPwm = output.isPwm;
          }

          if (this.#outputs[key]?.isInvertedPwm != output.isInvertedPwm) {
            changeList.push("Is Inverted Pwm");
            this.#outputs[key]!.isInvertedPwm = output.isInvertedPwm;
          }

          const failsafeValueChanged = this.#outputs[key]!.failsafeValue !== output.failsafeValue;
          if (failsafeValueChanged) {
            changeList.push("Failsafe Value");
          }
          // The value the device applies depends on whether the output is PWM and inverted.
          if (
            failsafeValueChanged ||
            changeList.includes("Is Pwm") ||
            changeList.includes("Is Inverted Pwm")
          ) {
            this.#outputs[key]!.updateFailsafeValue(output.failsafeValue);
          }

          if (this.#outputs[key]?.color != output.color) {
            changeList.push("Color");
            // Also updates color in cache
            this.#outputs[key]!.updateColor(output.color);
          }

          if (this.#outputs[key]?.automationTimeout != output.automationTimeout) {
            changeList.push("Automation Timeout");
            this.#outputs[key]!.updateAutomationTimeout(output.automationTimeout);
          }

          if (this.#outputs[key]?.deviceZoneId != output.deviceZoneId) {
            changeList.push("Device Zone");
            this.#outputs[key]!.deviceZoneId = output.deviceZoneId;
          }

          if (this.#outputs[key]?.parentOutputId != output.parentOutputId) {
            changeList.push("Parent Output");
            // Remove it from the old parent group if it had one, and add it to the new one if it has one.
            await (
              this.#outputs[this.#outputs[key]!.parentOutputId!] as OutputGroup
            )?.removeOutputAsync(this.#outputs[key]!.id);
            this.#outputs[key]!.updateParentOutputId(output.parentOutputId);
            if (output.parentOutputId) {
              await (this.#outputs[output.parentOutputId] as OutputGroup)?.setOutputAsync(
                this.#outputs[key]!,
              );
            }
          }

          if (changeList.length > 0) {
            this.#logger.info(
              `Updating output { model: ${this.#outputs[key]?.model}, id: ${
                this.#outputs[key]?.id
              } }. Changes: ${changeList.join(", ")}`,
            );
            outputListChanges = true;
          }
        } else {
          //Create if it doesn't
          this.#logger.info(`Creating output {model: ${output.model}, id: ${output.id}}`);
          promises.push(
            this.#createOutputAsync(output).catch((err) =>
              this.#logger.error("Could not build output", { ...outputLogFields(output), err }),
            ),
          );
          outputListChanges = true;
        }
      }
      await Promise.allSettled(promises);

      //Remove deleted ones
      const outputIdsFromDatabase = outputsFromDatabase.map((output) => output.id.toString());
      for (const key in this.#outputs) {
        if (!outputIdsFromDatabase.includes(key)) {
          try {
            this.#logger.info(
              `Deleting output {model: ${this.#outputs[key]?.model}, id: ${this.#outputs[key]?.id}}`,
            );
            await this.#removeOutputAsync(this.#outputs[key]!);
            outputListChanges = true;
          } catch (err) {
            this.#logger.error("Could not delete output", {
              ...this.#outputs[key]?.logFields,
              err,
            });
          }
        }
      }

      // Assign outputs to their parent groups after all creations are done to ensure parent groups are created before we try to assign children to them
      // Also only add new outputs here - we don't want to add them all every time. Updates are handled above, but here we need to make sure we're adding
      // the new children.
      for (const output of Object.values(this.#outputs)) {
        if (
          output.parentOutputId &&
          (this.#outputs[output.parentOutputId] as OutputGroup)
            .getChildren()
            .find((child) => child.id === output.id) == null
        ) {
          await (this.#outputs[output.parentOutputId] as OutputGroup)?.setOutputAsync(output);
        }
      }

      if (outputListChanges) {
        for (const output of Object.values(this.#outputs)) {
          if (output.model === Models.OUTPUT_GROUP) {
            (output as OutputGroup)?.updateShouldBePwmAsync();
          }
        }
      }

      profiler.done({
        message: "OutputList regenerate time",
        level: "debug",
      });
    } finally {
      this.#isUpdating = false;
    }
    return this;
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
    if (output.parentOutputId) {
      await (this.#outputs[output.parentOutputId] as OutputGroup)?.removeOutputAsync(output.id);
    }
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
