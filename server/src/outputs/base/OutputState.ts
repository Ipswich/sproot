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

  /**
   * Updates the control mode for the output; used to switch between manual and automatic modes
   * @param controlMode Mode to give system control to.
   */
  updateControlMode(controlMode: ControlMode) {
    this.controlMode = controlMode;
  }

  /**
   * Updates the lastValue property to the current value. This should be called before state is executed. It's here
   * to ensure that the lastValue is always in sync with the actual last executed state, even if setNewStateAsync
   * is not used to update the state (such as when automations are running and directly updating the state property).
   */
  updateLastState(value: number | null = this.value) {
    this.lastValue = value;
  }

  /**
   * Applies a new state to the object. This does NOT immediately execute the state, but merely updates the state object.
   * The executeState() method must be called to actually execute the state, and should be used in conjunction with this to
   * ensure that the recorded state is always in sync with the actual state of the output. This method rounds numbers below
   * 0 to 0 and above 100 to 100.
   * @param newState New state to set
   * @param targetControlMode Determines which state will be overwritten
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

  /**
   * Adds the current state of the output to the database.
   */
  async addCurrentStateToDatabaseAsync(power?: OutputPowerValues): Promise<void> {
    await this.#outputsRepository.addOutputStateAsync({
      id: this.#outputId,
      value: this.value,
      controlMode: this.controlMode,
      ...power,
    });
  }
}
