import { Pca9685Driver } from "pca9685";
import { openSync } from "i2c-bus";
import { OutputBase } from "./base/OutputBase";
import { OutputConfiguration } from "./OutputConfiguration";
import type { IOutputsRepository } from "../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../database/repositories/subcontrollers/ISubcontrollersRepository";
import { AvailableDevice } from "@sproot/common/outputs/AvailableDevice";
import winston from "winston";
import { MultiOutputBase } from "./base/MultiOutputBase";
import { IEventBus } from "../eventbus/IEventBus";
import { ControlMode } from "./base/IOutputBase";

const PCA9685_ADDRESSES = Array.from(
  { length: 64 },
  (_, index) => `0x${(0x40 + index).toString(16).toUpperCase()}`,
);
const PCA9685_PINS = Array.from({ length: 16 }, (_, index) => index.toString());

/**
 * Sends one write at a time to a PCA9685, starting once the driver has set the board up. The driver reports a failed
 * write without saying which one it was, and switches every channel off during setup.
 */
class PCA9685Board {
  #driver: Pca9685Driver;
  #lastWrite: Promise<void>;
  #onDriverError: (error: unknown) => void = () => {};

  constructor(address: string, frequency: number, logger: winston.Logger) {
    let finishSetup = () => {};
    this.#lastWrite = new Promise((resolve) => {
      finishSetup = resolve;
    });
    this.#onDriverError = (error) => {
      logger.error("Could not set up PCA9685", { "sproot.output.address": address, err: error });
      finishSetup();
    };
    this.#driver = new Pca9685Driver(
      {
        i2c: openSync(1),
        address: parseInt(address),
        frequency,
        debug: false,
      },
      (error: unknown) => {
        if (error) {
          this.#onDriverError(error);
        } else {
          finishSetup();
        }
      },
    );
  }

  /** Sets a channel's duty cycle, from 0 to 1. Rejects when the write fails. */
  setDutyCycleAsync(channel: number, dutyCycle: number): Promise<void> {
    const write = this.#lastWrite.then(
      () =>
        new Promise<void>((resolve, reject) => {
          this.#onDriverError = reject;
          this.#driver.setDutyCycle(channel, dutyCycle, undefined, (error: unknown) =>
            error ? reject(error) : resolve(),
          );
        }),
    );
    this.#lastWrite = write.catch(() => {});
    return write;
  }
}

class PCA9685 extends MultiOutputBase<PCA9685Board> {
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
    super(
      eventBus,
      outputsRepository,
      outputActionsRepository,
      subcontrollersRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      frequency,
      logger,
    );
  }

  async createOutputAsync(output: OutputConfiguration): Promise<OutputBase | undefined> {
    if (!this.boardRecord[output.address]) {
      this.boardRecord[output.address] = new PCA9685Board(
        output.address,
        this.frequency,
        this.logger,
      );
      this.usedPins[output.address] = [];
    }

    const board = this.boardRecord[output.address];
    this.outputs[output.id] = await PCA9685Output.createInstanceAsync(
      board as PCA9685Board,
      output,
      this.eventBus,
      this.outputsRepository,
      this.outputActionsRepository,
      this.maxCacheSize,
      this.initialCacheLookback,
      this.cacheBucketMinutes,
      this.logger,
    );
    if (Array.isArray(this.usedPins[output.address])) {
      (this.usedPins[output.address] as string[]).push(output.pin);
    }
    return this.outputs[output.id];
  }

  override async getAvailableDevices(
    address?: string,
    filterUsed: boolean = true,
  ): Promise<AvailableDevice[]> {
    const addresses = address ? [address] : PCA9685_ADDRESSES;

    return addresses
      .map((candidateAddress) => {
        const usedPins = Array.isArray(this.usedPins[candidateAddress])
          ? (this.usedPins[candidateAddress] as string[])
          : [];
        const availablePins = filterUsed
          ? PCA9685_PINS.filter((pin) => !usedPins.includes(pin))
          : [...PCA9685_PINS];

        return {
          alias: null,
          address: candidateAddress,
          pins: availablePins,
          subcontrollerId: null,
          externalId: null,
        };
      })
      .filter((device) => device.pins != null && device.pins.length > 0);
  }

  override async [Symbol.asyncDispose](): Promise<void> {
    for (const output of Object.values(this.outputs)) {
      await output[Symbol.asyncDispose]();
    }
  }
}

class PCA9685Output extends OutputBase {
  pca9685: PCA9685Board;

  static async createInstanceAsync(
    pca9685: PCA9685Board,
    output: OutputConfiguration,
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ): Promise<PCA9685Output> {
    const pca9685Output = new PCA9685Output(
      pca9685,
      output,
      eventBus,
      outputsRepository,
      outputActionsRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );
    await pca9685Output.#turnOffOnCreationAsync();
    return pca9685Output.initializeAsync();
  }

  private constructor(
    pca9685: PCA9685Board,
    output: OutputConfiguration,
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
    this.pca9685 = pca9685;
  }

  /** Sends a saved manual value to the channel. An output in a group gets its value from the group instead. */
  protected override async initializeAsync(): Promise<this> {
    await super.initializeAsync();
    if (this.controlMode === ControlMode.manual && this.parentOutputId == null) {
      await this.executeStateAsync();
    }
    return this;
  }

  async executeStateAsync(forceExecution: boolean = false): Promise<void> {
    await this.executeStateHelperAsync((value) => this.#sendAsync(value), forceExecution);
  }

  /** Turns the channel off, as other outputs do on shutdown or delete. */
  override async [Symbol.asyncDispose](): Promise<void> {
    await super[Symbol.asyncDispose]();
    if (this.isDeviceShared) {
      return;
    }
    try {
      await this.#turnOffAsync();
    } catch (error) {
      this.logger.warn("Failed to turn off PCA9685 output", { ...this.logFields, err: error });
    }
  }

  /** Makes the channel match the output's initial value of 0, whatever the driver or a previous output left on it. */
  async #turnOffOnCreationAsync(): Promise<void> {
    try {
      await this.#turnOffAsync();
    } catch (error) {
      this.state.updateLastState(null);
      this.logger.error("Failed to turn off PCA9685 output", { ...this.logFields, err: error });
    }
  }

  #turnOffAsync(): Promise<void> {
    return this.#sendAsync(this.isInvertedPwm ? 100 : 0);
  }

  /** Sends a value from 0 to 100 as the device takes it, already inverted for an inverted output. */
  #sendAsync(value: number): Promise<void> {
    return this.pca9685.setDutyCycleAsync(parseInt(this.pin), value / 100);
  }
}

export { PCA9685, PCA9685Output };
