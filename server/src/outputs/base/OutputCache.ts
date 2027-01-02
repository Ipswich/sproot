import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import { OutputModeState } from "../OutputModeState";
import { QueueCache } from "@sproot/common/utility/QueueCache";
import winston from "winston";

export class OutputCache {
  queueCache: QueueCache<OutputModeState>;
  #outputsRepository: IOutputsRepository;
  logger: winston.Logger;
  constructor(maxSize: number, outputsRepository: IOutputsRepository, logger: winston.Logger) {
    this.queueCache = new QueueCache(maxSize);
    this.#outputsRepository = outputsRepository;
    this.logger = logger;
  }

  get(offset?: number, limit?: number): OutputModeState[] {
    return this.queueCache.get(offset, limit);
  }

  async loadFromDatabaseAsync(
    outputId: number,
    minutes: number,
    bucketMinutes: number = 5,
  ): Promise<void> {
    this.queueCache.clear();
    const states = await this.#outputsRepository.getBucketedOutputStatesAsync(
      { id: outputId },
      new Date(),
      minutes,
      bucketMinutes,
    );
    const savedStates =
      states ??
      (await this.#outputsRepository.getOutputStatesAsync({ id: outputId }, new Date(), minutes));
    for (const savedState of savedStates) {
      const newState = {
        controlMode: savedState.controlMode,
        value: savedState.value,
        logTime: savedState.logTime,
      } as OutputModeState;
      this.queueCache.addData(newState);
    }
  }

  addData(state: OutputModeState, now = new Date()): void {
    if (state.value == undefined) {
      return;
    }

    this.queueCache.addData({
      controlMode: state.controlMode,
      value: state.value,
      logTime: now,
    } as OutputModeState);
  }

  clear(): void {
    this.queueCache.clear();
  }
}
