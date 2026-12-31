import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { ControlMode, IOutputBase } from "@sproot/common/outputs/IOutputBase";

import winston from "winston";
import { SDBOutputState } from "@sproot/database/SDBOutputState";
import { AvailableDevice } from "@sproot/common/outputs/AvailableDevice";
import { OutputBase } from "./OutputBase";
import { SDBOutput } from "@sproot/database/SDBOutput";
import { IEventBus } from "../../eventbus/IEventBus";

export abstract class MultiOutputBase<TBoard = unknown> implements AsyncDisposable {
  readonly boardRecord: Record<string, TBoard> = {};
  readonly outputs: Record<string, OutputBase> = {};
  readonly usedPins: Record<string, string[] | Record<string, string[]>> = {};
  protected eventBus: IEventBus;
  protected outputsRepository: IOutputsRepository;
  protected outputActionsRepository: IOutputActionsRepository;
  protected subcontrollersRepository: ISubcontrollersRepository;
  protected frequency: number;
  protected maxCacheSize: number;
  protected initialCacheLookback: number;
  protected cacheBucketMinutes: number;
  protected logger: winston.Logger;

  constructor(
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    subcontrollersRepository: ISubcontrollersRepository,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    frequency: number = 800,
    logger: winston.Logger,
  ) {
    this.eventBus = eventBus;
    this.outputsRepository = outputsRepository;
    this.outputActionsRepository = outputActionsRepository;
    this.subcontrollersRepository = subcontrollersRepository;
    this.maxCacheSize = maxCacheSize;
    this.initialCacheLookback = initialCacheLookback;
    this.cacheBucketMinutes = cacheBucketMinutes;
    this.frequency = frequency;
    this.logger = logger;
  }

  abstract createOutputAsync(output: SDBOutput): Promise<IOutputBase | undefined>;
  abstract getAvailableDevices(
    address?: string,
    filterUsed?: boolean,
    subcontrollerId?: number,
  ): Promise<AvailableDevice[]>;
  abstract [Symbol.asyncDispose](): Promise<void>;

  get outputData(): Record<string, IOutputBase> {
    const cleanObject: Record<string, IOutputBase> = {};
    for (const key in this.outputs) {
      if (this.outputs[key]) {
        cleanObject[key] = this.outputs[key]?.outputData;
      }
    }
    return cleanObject;
  }

  async updateControlModeAsync(outputId: string, controlMode: ControlMode) {
    this.outputs[outputId]?.state.updateControlMode(controlMode);
    await this.outputs[outputId]?.executeStateAsync();
  }

  setAndExecuteStateAsync = async (outputId: string, newState: SDBOutputState) =>
    this.outputs[outputId]?.setAndExecuteStateAsync(newState);

  disposeOutputAsync(output: OutputBase): Promise<void> {
    if (output.subcontrollerId != undefined) {
      const usedPins = (
        this.usedPins[output.subcontrollerId] as Record<string, string[]> | undefined
      )?.[output.address];
      return this.#disposeOutputHelperAsync(output, usedPins);
    } else {
      const usedPins = this.usedPins[output.address];
      return this.#disposeOutputHelperAsync(output, usedPins as string[]);
    }
  }

  async #disposeOutputHelperAsync(output: OutputBase, usedPins?: string[]): Promise<void> {
    if (usedPins) {
      if (usedPins.includes(output.pin)) {
        await output[Symbol.asyncDispose]();
        usedPins.splice(usedPins.indexOf(output.pin), 1);
        delete this.outputs[output.id];
        if (usedPins.length === 0) {
          delete this.boardRecord[output.address];
          delete this.usedPins[output.address];
        }
      }
    }
  }
}
