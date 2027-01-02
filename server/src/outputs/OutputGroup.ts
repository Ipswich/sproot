import { SDBOutput } from "@sproot/common/database/SDBOutput";
import type { IOutputsRepository } from "../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../database/repositories/automations/actions/IOutputActionsRepository";
import { OutputBase } from "./base/OutputBase";
import { NO_POWER_VALUES, WattsReading } from "./base/PowerReadings";
import { SDBOutputState } from "@sproot/common/database/SDBOutputState";
import { ControlMode, OutputPower, OutputPowerValues } from "@sproot/common/outputs/IOutputBase";
import winston from "winston";
import { IEventBus } from "../eventbus/IEventBus";

export class OutputGroup extends OutputBase {
  readonly outputs: { [outputId: number]: OutputBase } = {};

  static async createInstanceAsync(
    output: SDBOutput,
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ): Promise<OutputGroup> {
    const outputGroup = new OutputGroup(
      output,
      eventBus,
      outputsRepository,
      outputActionsRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );

    await outputGroup.initializeAsync();
    outputGroup.isPwm = outputGroup.#shouldPwmBeEnabled();
    return outputGroup;
  }

  private constructor(
    output: SDBOutput,
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ) {
    super(
      output,
      eventBus,
      outputsRepository,
      outputActionsRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );
  }

  async setOutputAsync(output: OutputBase) {
    this.outputs[output.id] = output;
    this.isPwm = this.#shouldPwmBeEnabled();
    // If we change Pwm state, we want to update group output value (rounding).
    // Child outputs shouldn't need to have their state updated since this is only relevant
    // when going from pwm to non-pwm.
    await super.setStateAsync(this.state.get());

    await output.setStateAsync(this.state.get());
    await output.updateControlModeAsync(this.state.controlMode);
    await output.executeStateAsync();
  }

  removeOutputAsync(outputId: number) {
    if (!this.outputs[outputId]) {
      return;
    }
    delete this.outputs[outputId];
    this.isPwm = this.#shouldPwmBeEnabled();
    // If we change from pwm to not, we want to update group output value (rounding).
    // Child outputs shouldn't need to have their state updated since this is only relevant
    // when going from pwm to non-pwm.
    return super.setStateAsync(this.state.get());
  }

  /** Removes an output that is being replaced, without adjusting the group's value to the remaining outputs. */
  detachOutput(outputId: number): void {
    delete this.outputs[outputId];
  }

  updateShouldBePwmAsync(): void {
    this.isPwm = this.#shouldPwmBeEnabled();
  }

  getChildren(): OutputBase[] {
    return Object.values(this.outputs);
  }

  /** Volts and amps stay null, since combining them depends on how the children are wired. */
  override get power(): OutputPower | null {
    const readings = this.#getMeteredChildren()
      .map((output) => output.power)
      .filter((power) => power !== null);
    if (readings.length === 0) {
      return this.getChildren().some((output) => output.isMeterUnknown)
        ? { ...NO_POWER_VALUES, isPartial: false, logTime: null }
        : null;
    }

    const watts = sumUnlessMissing(readings.map((power) => power.watts));
    const logTimes = readings.map((power) => power.logTime).filter((logTime) => logTime !== null);
    return {
      ...NO_POWER_VALUES,
      watts,
      isPartial:
        readings.length < this.getChildren().length || readings.some((power) => power.isPartial),
      logTime: watts === null ? null : getEarliest(logTimes),
    };
  }

  #getMeteredChildren(): OutputBase[] {
    return this.getChildren().filter((output) => output.power !== null && !output.isMeterUnknown);
  }

  /** The sum of the metered children, as old as the oldest reading. Null while a metered child has none. */
  override get latestWatts(): WattsReading | null {
    const readings = this.#getMeteredChildren().map((output) => output.latestWatts);
    return readings.reduce(
      (total, reading) =>
        total && reading
          ? {
              watts: total.watts + reading.watts,
              readAt: reading.readAt < total.readAt ? reading.readAt : total.readAt,
              isSettled: total.isSettled && reading.isSettled,
            }
          : null,
      readings[0] ? { watts: 0, readAt: readings[0].readAt, isSettled: true } : null,
    );
  }

  override get minutePower(): OutputPowerValues {
    const metered = this.#getMeteredChildren();
    if (metered.length === 0) {
      return NO_POWER_VALUES;
    }
    return {
      ...NO_POWER_VALUES,
      watts: sumUnlessMissing(metered.map((output) => output.minutePower.watts)),
    };
  }

  override setStateAsync(newState: SDBOutputState): Promise<void> {
    return this.#runFunctionOnAllOutputsAsync(
      (output) => {
        // Child outputs control their own automatic state
        return output.controlMode === ControlMode.automatic
          ? Promise.resolve()
          : output.setStateAsync(newState);
      },
      () => super.setStateAsync(newState),
    );
  }

  override updateControlModeAsync(controlMode: ControlMode): Promise<void> {
    return this.#runFunctionOnAllOutputsAsync(
      (output) => output.updateControlModeAsync(controlMode),
      () => super.updateControlModeAsync(controlMode),
    );
  }

  async executeStateAsync(forceExecution: boolean = false): Promise<void> {
    await this.executeStateHelperAsync(
      (_) =>
        this.#runFunctionOnAllOutputsAsync((output) => {
          // Child outputs control their own automatic execution
          return output.controlMode === ControlMode.automatic
            ? Promise.resolve()
            : output.executeStateAsync(forceExecution);
        }),
      forceExecution,
    );
  }

  override async [Symbol.asyncDispose](): Promise<void> {
    await super[Symbol.asyncDispose]();
    for (const output of Object.values(this.outputs)) {
      await this.removeOutputAsync(output.id);
    }
    return;
  }

  async #runFunctionOnAllOutputsAsync(
    runOnOtherFunc: (output: OutputBase) => Promise<void>,
    runOnSelfFunc?: () => Promise<void>,
  ): Promise<void> {
    const promises: Promise<void>[] = [];
    for (const output of Object.values(this.outputs)) {
      promises.push(runOnOtherFunc(output));
    }
    if (runOnSelfFunc) {
      promises.push(runOnSelfFunc());
    }
    await Promise.all(promises);
  }

  #shouldPwmBeEnabled(): boolean {
    for (const output of Object.values(this.outputs)) {
      if (output.isPwm) {
        return true;
      }
    }
    return false;
  }
}

function sumUnlessMissing(values: (number | null)[]): number | null {
  let sum = 0;
  for (const value of values) {
    if (value === null) {
      return null;
    }
    sum += value;
  }
  return sum;
}

function getEarliest(times: Date[]): Date | null {
  return times.reduce<Date | null>(
    (earliest, time) => (earliest === null || time < earliest ? time : earliest),
    null,
  );
}
