import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import { SDBOutputState } from "@sproot/common/database/SDBOutputState";
import { IOutputState, ControlMode, OutputPowerValues } from "@sproot/common/outputs/IOutputBase";

export class OutputState implements IOutputState {
  /** The value last sent to or reported by the device, or null when it is unknown. */
  lastValue: number | null;
  manual: SDBOutputState;
  automatic: SDBOutputState;
  controlMode: ControlMode;
  #outputId: number;
  #outputsRepository: IOutputsRepository;

  constructor(outputId: number, outputsRepository: IOutputsRepository) {
    this.manual = {
      controlMode: ControlMode.manual,
      value: 0,
      logTime: new Date().toISOString(),
    } as SDBOutputState;
    this.automatic = {
      controlMode: ControlMode.automatic,
      value: 0,
      logTime: new Date().toISOString(),
    } as SDBOutputState;
    this.controlMode = ControlMode.automatic;
    this.lastValue = 0;
    this.#outputsRepository = outputsRepository;
    this.#outputId = outputId;
  }

  async loadAsync() {
    const lastState = await this.#outputsRepository.getLastOutputStateAsync(this.#outputId);
    if (lastState[0]?.controlMode == ControlMode.manual) {
      this.controlMode = ControlMode.manual;
      await this.setNewStateAsync(lastState[0]);
    }
  }

  get(): SDBOutputState {
    switch (this.controlMode) {
      case ControlMode.manual:
        return this.manual;
      case ControlMode.automatic:
        return this.automatic;
    }
  }

  get value(): number {
    switch (this.controlMode) {
      case ControlMode.manual:
        return this.manual.value;
      case ControlMode.automatic:
        return this.automatic.value;
    }
  }

  get logTime(): string {
    switch (this.controlMode) {
      case ControlMode.manual:
        return this.manual.logTime;
      case ControlMode.automatic:
        return this.automatic.logTime;
    }
  }

  updateControlMode(controlMode: ControlMode) {
    this.controlMode = controlMode;
  }

  /**
   * Records the value being sent to the device, or null when it is unknown whether the device holds
   * it.
   */
  updateLastState(value: number | null = this.value) {
    this.lastValue = value;
  }

  /**
   * Sets the state of `newState`'s control mode, limiting its value to 0 to 100, and saves the
   * current state to the database. The device only changes once the state is executed.
   */
  async setNewStateAsync(newState: SDBOutputState) {
    newState.value = Math.min(100, Math.max(0, newState.value));
    switch (newState.controlMode) {
      case ControlMode.manual:
        this.manual = newState;
        break;
      case ControlMode.automatic:
        this.automatic = newState;
        break;
    }
    await this.updateDatabaseStateAsync();
  }

  /**
   * Updates the last recorded state in the database.
   * This is used for second granularity, as opposed to minute granularity.
   */
  async updateDatabaseStateAsync(): Promise<void> {
    await this.#outputsRepository.updateLastOutputStateAsync({
      id: this.#outputId,
      value: this.value,
      controlMode: this.controlMode,
    });
  }

  async addCurrentStateToDatabaseAsync(power?: OutputPowerValues): Promise<void> {
    await this.#outputsRepository.addOutputStateAsync({
      id: this.#outputId,
      value: this.value,
      controlMode: this.controlMode,
      ...power,
    });
  }
}
