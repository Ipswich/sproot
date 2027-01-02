import type { IOutputsRepository } from "../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../database/repositories/automations/actions/IOutputActionsRepository";
import { OutputConfiguration } from "../OutputConfiguration";
import { OutputModeState } from "../OutputModeState";
import { IOutputBase, ControlMode, OutputPower, OutputPowerValues } from "./IOutputBase";
import { OutputCache } from "./OutputCache";
import { NO_POWER_VALUES, WattsReading } from "./PowerReadings";
import winston from "winston";
import { OutputState } from "./OutputState";
import { OutputActionManager } from "../../automation/outputs/OutputActionManager";
import { Models } from "@sproot/common/outputs/Models";
import { IEventBus } from "../../eventbus/IEventBus";
import { Attributes } from "@opentelemetry/api";
import { recordOutputStateChange } from "../../telemetry/Metrics";
import { OUTPUT_STATE_CHANGE_SPAN, recordSpanFailure, withSpanAsync } from "../../telemetry/Spans";

/** Fields that identify an output in structured logs. */
export function outputLogFields(
  output: Pick<OutputConfiguration, "id" | "model" | "address" | "pin" | "subcontrollerId">,
): Record<string, string | number> {
  return {
    "sproot.output.id": output.id,
    "sproot.output.model": output.model,
    ...(output.address ? { "sproot.output.address": output.address } : {}),
    ...(output.pin ? { "sproot.output.pin": output.pin } : {}),
    ...(output.subcontrollerId != null
      ? { "sproot.subcontroller.id": output.subcontrollerId }
      : {}),
  };
}

export abstract class OutputBase implements IOutputBase, AsyncDisposable {
  readonly id: number;
  readonly model: keyof typeof Models;
  readonly subcontrollerId: number | null = null;
  address: string;
  readonly pin: string;
  deviceZoneId: number | null;
  parentOutputId: number | null;
  name: string;
  isPwm: boolean;
  isInvertedPwm: boolean;
  state: OutputState;
  color: string;
  automationTimeout: number;
  failsafeValue: number | null;
  /** Set before disposal when another output drives the same device, so that disposal does not turn it off. */
  isDeviceShared = false;
  readonly eventBus: IEventBus;
  readonly outputsRepository: IOutputsRepository;
  readonly outputActionsRepository: IOutputActionsRepository;
  readonly logger: winston.Logger;
  #cache: OutputCache;
  #initialCacheLookback: number;
  #cacheBucketMinutes: number;
  #actionManager: OutputActionManager | null = null;
  #isExecuting = false;
  #isDisposed = false;
  #hasAutomationValue = false;
  /** Whether the device is on as far as its last answer shows, or null when that is unknown. */
  #isDeviceOn: boolean | null = false;
  /** The on or off value that the device did not take, as its own report after a failed write showed. */
  #refusedIsOn: boolean | null = null;
  #switchedAt: Date | null = null;

  constructor(
    configuration: OutputConfiguration,
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ) {
    this.id = configuration.id;
    this.model = configuration.model;
    this.subcontrollerId = configuration.subcontrollerId;
    this.address = configuration.address;
    this.pin = configuration.pin;
    this.deviceZoneId = configuration.deviceZoneId;
    this.parentOutputId = configuration.parentOutputId;
    this.name = configuration.name;
    this.isPwm = configuration.isPwm ? true : false;
    this.isInvertedPwm = configuration.isPwm && configuration.isInvertedPwm ? true : false;
    this.state = new OutputState(configuration.id, outputsRepository);
    this.color = configuration.color;
    this.automationTimeout = configuration.automationTimeout;
    this.failsafeValue =
      configuration.failsafeValue === undefined ? 0 : configuration.failsafeValue;
    this.eventBus = eventBus;
    this.outputsRepository = outputsRepository;
    this.outputActionsRepository = outputActionsRepository;
    this.logger = logger;
    this.#cache = new OutputCache(maxCacheSize, outputsRepository, logger);
    this.#initialCacheLookback = initialCacheLookback;
    this.#cacheBucketMinutes = cacheBucketMinutes;
  }

  get logFields(): Record<string, string | number> {
    return outputLogFields(this);
  }

  get value(): number {
    return this.state.value;
  }

  get controlMode(): ControlMode {
    return this.state.controlMode;
  }

  get actionWarnings(): IOutputBase["actionWarnings"] {
    return this.#actionManager?.actionWarnings ?? [];
  }

  get activeConflict(): IOutputBase["activeConflict"] {
    return this.#actionManager?.activeConflict ?? null;
  }

  get triggeredBy(): IOutputBase["triggeredBy"] {
    return this.#actionManager?.triggeredBy ?? [];
  }

  get power(): OutputPower | null {
    return null;
  }

  /** True while nothing shows whether the device has a meter: it has not been seen, and has no power history. */
  get isMeterUnknown(): boolean {
    return false;
  }

  /** The latest power reading, whatever its age, or null when there is none. */
  get latestWatts(): WattsReading | null {
    return null;
  }

  get minutePower(): OutputPowerValues {
    return NO_POWER_VALUES;
  }

  get outputData(): IOutputBase {
    const {
      id,
      model,
      subcontrollerId,
      address,
      name,
      pin,
      deviceZoneId,
      parentOutputId,
      isPwm,
      isInvertedPwm,
      color,
      state,
      automationTimeout,
      failsafeValue,
    } = this;

    return {
      id,
      model,
      subcontrollerId,
      address,
      name,
      pin,
      deviceZoneId,
      parentOutputId,
      isPwm,
      isInvertedPwm,
      color,
      state,
      automationTimeout,
      failsafeValue,
      actionWarnings: this.actionWarnings,
      activeConflict: this.activeConflict,
      triggeredBy: this.triggeredBy,
      power: this.power,
    };
  }

  /**
   * Executes the current state of the output, setting the physical state of the output to the recorded state
   * (respecting the current ControlMode).
   */
  abstract executeStateAsync(forceExecution?: boolean): Promise<void>;

  closePowerMinute(): void {}

  /** Stops handling automations and sending values, including those already on their way through this instance. */
  async [Symbol.asyncDispose](): Promise<void> {
    this.#isDisposed = true;
    this.#actionManager?.[Symbol.dispose]();
  }

  /** Records a value that the device reports. */
  protected confirmDeviceValue(value: number): void {
    this.state.updateLastState(value);
    this.#recordSwitch(value);
  }

  /**
   * Settles whether the device is on after a failed write, from the state it reports. The value it should hold
   * stays unknown, so that the write is still tried again.
   */
  protected settleAfterFailedWrite(isOn: boolean): void {
    if (this.#isDeviceOn !== null || this.#isExecuting) {
      return;
    }
    const shouldBeOn = this.value > 0;
    this.#isDeviceOn = isOn;
    this.#refusedIsOn = isOn === shouldBeOn ? null : shouldBeOn;
    this.#switchedAt = new Date();
  }

  #recordSwitch(value: number): void {
    const isOn = value > 0;
    this.#refusedIsOn = null;
    if (isOn !== this.#isDeviceOn) {
      this.#isDeviceOn = isOn;
      this.#switchedAt = new Date();
    }
  }

  /** Whether a reading from `time` shows the device after it took, or is known not to have taken, the current value. */
  protected isAfterSwitch(time: Date): boolean {
    const isOn = this.value > 0;
    return (
      (this.#isDeviceOn === isOn || this.#refusedIsOn === isOn) &&
      (this.#switchedAt === null || time > this.#switchedAt)
    );
  }

  /** Loads the output's state and cache, and starts handling its automation actions. */
  protected async initializeAsync(): Promise<this> {
    await this.state.loadAsync();
    await this.loadCacheFromDatabaseAsync();
    this.#actionManager = await OutputActionManager.createInstanceAsync(
      this.parentOutputId ?? this.id,
      this.#actionFunctionWrapperAsync.bind(this),
      this.eventBus,
      this.outputActionsRepository,
      this.logger,
      this.automationTimeout,
      () => this.isPwm,
    );

    return this;
  }

  /** Whether this instance drives the device that `saved` describes. */
  isSameDevice(
    saved: Pick<OutputConfiguration, "model" | "subcontrollerId" | "address" | "pin">,
  ): boolean {
    return (
      this.model === saved.model &&
      this.address === saved.address &&
      this.pin === saved.pin &&
      this.subcontrollerId == saved.subcontrollerId
    );
  }

  /** Sends everything the device holds for this output again, after another output has written to the device. */
  async resendAsync(): Promise<void> {
    await this.executeStateAsync(true);
  }

  /** Called before the output moves to another device, to turn off a device that disposal would leave on. */
  async turnOffBeforeMoveAsync(): Promise<void> {}

  /**
   * Continues with the state and automation timeout of the output that this one replaces, without sending the value
   * to the device. A value that an automation has already given this output stays, unless that timeout is running.
   */
  async takeOverStateAsync(replaced: OutputBase): Promise<void> {
    this.state.updateControlMode(replaced.state.controlMode);
    const isTimeoutRunning =
      replaced.#actionManager != null && this.#actionManager?.continueFrom(replaced.#actionManager);
    const states = [replaced.state.manual];
    if (isTimeoutRunning || !this.#hasAutomationValue) {
      states.push(replaced.state.automatic);
    }
    // Both states are set before the first save ends, so a failed save loses neither.
    await Promise.all(states.map((state) => this.setStateAsync(state)));
  }

  /** Adjusts both states to the output's PWM setting, and sends the current one to the device again. */
  async reapplyStateAsync(): Promise<void> {
    await this.setStateAsync(this.state.manual);
    await this.setStateAsync(this.state.automatic);
    await this.executeStateAsync(true);
  }

  updateName(name: string): void {
    this.name = name;
  }

  updateColor(color: string): void {
    this.color = color;
  }

  updateAutomationTimeout(timeoutSeconds: number): void {
    this.automationTimeout = timeoutSeconds;
    if (this.#actionManager) {
      this.#actionManager.automationTimeout = timeoutSeconds;
    }
  }

  updateFailsafeValue(failsafeValue: number | null): void {
    this.failsafeValue = failsafeValue;
  }

  updateParentOutputId(parentOutputId: number | null): void {
    this.parentOutputId = parentOutputId;
    if (this.#actionManager) {
      this.#actionManager.outputId = parentOutputId ?? this.id;
    }
  }

  /**
   * Sets the state of `newState`'s control mode and executes it, so the device matches the state.
   */
  async setAndExecuteStateAsync(newState: OutputModeState): Promise<void> {
    await this.setStateAsync(newState);
    await this.executeStateAsync();
  }

  async setStateAsync(newState: OutputModeState): Promise<void> {
    const tempState = { ...newState };
    // Normalize non-PWM outputs to only allow 0 or 100
    if (!this.isPwm) {
      if (tempState.value > 0 && tempState.value < 100) {
        tempState.value = 100;
      }
    }
    await this.state.setNewStateAsync(tempState);
  }

  getCachedReadings(offset?: number, limit?: number): OutputModeState[] {
    return this.#cache.get(offset, limit);
  }

  /** Stores the current state in the cache and the database. Throws if the database write fails. */
  async updateDataStoresAsync(): Promise<void> {
    this.addCurrentStateToCache();

    try {
      await this.state.addCurrentStateToDatabaseAsync(this.minutePower);
    } catch (error) {
      this.logger.error("Error adding state to database for output", {
        ...this.logFields,
        err: error,
      });
      throw error;
    }
  }

  async updateControlModeAsync(controlMode: ControlMode): Promise<void> {
    this.state.updateControlMode(controlMode);
    await this.executeStateAsync();
  }

  protected addCurrentStateToCache(): void {
    this.#cache.addData(this.state.get());
    this.logger.info(
      `Updated cached states for output {id: ${this.id}}. Cache size - ${this.#cache.get().length}`,
    );
  }

  protected async loadCacheFromDatabaseAsync(): Promise<void> {
    try {
      await this.#cache.loadFromDatabaseAsync(
        this.id,
        this.#initialCacheLookback,
        this.#cacheBucketMinutes,
      );
      this.logger.info(
        `Loaded cached states for output {id: ${this.id}}. Cache size - ${this.#cache.get().length}`,
      );
    } catch (err) {
      this.logger.error("Failed to load cached states", {
        ...this.logFields,
        err,
      });
    }
  }

  /**
   * Returns false when `executionFnAsync` threw, so the device may not hold the value. A value that was set in the
   * meantime is sent afterwards. Does nothing once the output is disposed of.
   */
  protected async executeStateHelperAsync(
    executionFnAsync: (value: number) => Promise<void>,
    forceExecution: boolean,
  ): Promise<boolean> {
    if (this.#isDisposed) {
      return true;
    }
    if (!forceExecution) {
      if (this.#isExecuting) {
        this.logger.verbose(
          `Output { Model: ${this.model}, id: ${this.id} } is already updating. Skipping state execution.`,
        );
        return true;
      }
      if (this.value == this.state.lastValue) {
        return true;
      }
    }
    const value = this.value;
    let isSuccessful: boolean;
    try {
      const validatedValue = this.#validateAndFixValue(value);
      this.#isExecuting = true;
      if (validatedValue === undefined) {
        return true;
      }
      isSuccessful = await withSpanAsync(
        OUTPUT_STATE_CHANGE_SPAN,
        { attributes: this.#stateChangeSpanAttributes(validatedValue) },
        async (span) => {
          try {
            this.logger.verbose(
              `Executing ${this.controlMode} state for ${this.model.toLowerCase()} id: ${this.id}, pin: ${this.pin}. New value: ${validatedValue}`,
            );
            this.state.updateLastState();
            await executionFnAsync(validatedValue);
            this.#recordSwitch(value);
            recordOutputStateChange(this, this.controlMode, "success");
            return true;
          } catch (error) {
            recordSpanFailure(span, error);
            recordOutputStateChange(this, this.controlMode, "failure");
            // A failed write may or may not have reached the device, so the next execution writes the value again.
            this.state.updateLastState(null);
            if (this.#refusedIsOn !== value > 0) {
              this.#isDeviceOn = null;
              this.#refusedIsOn = null;
            }
            this.logger.error("Error executing state for output", {
              ...this.logFields,
              err: error,
            });
            return false;
          }
        },
      );
    } finally {
      this.#isExecuting = false;
    }
    if (this.value === value) {
      return isSuccessful;
    }
    if (isSuccessful) {
      this.state.updateLastState(value);
    }
    return this.executeStateHelperAsync(executionFnAsync, false);
  }

  #stateChangeSpanAttributes(value: number): Attributes {
    const automationIds = this.triggeredBy.map((participant) => participant.automationId);
    return {
      ...this.logFields,
      "sproot.output.control_mode": this.controlMode,
      "sproot.output.value": value,
      ...(this.controlMode === ControlMode.automatic && automationIds.length > 0
        ? { "sproot.automation.ids": automationIds }
        : {}),
    };
  }

  /**
   * Stores the automatic state, and executes it when the output is under automatic control. Without a new value, it
   * only sends the current one again if the device may not hold it.
   */
  async #actionFunctionWrapperAsync(actionValue: number | undefined): Promise<boolean> {
    if (actionValue === undefined) {
      if (this.controlMode === ControlMode.automatic && this.state.lastValue === null) {
        await this.executeStateAsync();
      }
      return false; // No action to take (output in timeout or precedence conflict)
    }

    this.#hasAutomationValue = true;
    await this.setStateAsync({
      value: actionValue ?? 0,
      controlMode: ControlMode.automatic,
      logTime: new Date(),
    } as OutputModeState);

    if (this.controlMode !== ControlMode.automatic) {
      return false;
    }
    await this.executeStateAsync();
    return true;
  }

  #validateAndFixValue(value: number): number | undefined {
    if (!this.isPwm && value != 0 && value != 100) {
      this.logger.error("Could not set PWM for output. Output is not a PWM output", this.logFields);
      return;
    }
    return this.isInvertedPwm ? 100 - value : value;
  }
}
