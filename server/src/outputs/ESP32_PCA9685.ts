import { OutputBase, outputLogFields } from "./base/OutputBase";
import { OutputConfiguration } from "./OutputConfiguration";
import { Subcontroller } from "../subcontrollers/Subcontroller";
import type { IOutputsRepository } from "../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../database/repositories/subcontrollers/ISubcontrollersRepository";
import { AvailableDevice } from "@sproot/common/outputs/AvailableDevice";
import winston from "winston";
import { MultiOutputBase } from "./base/MultiOutputBase";
import { ESP32ConnectionRegistry } from "../esp32/ESP32ConnectionRegistry";
import { ESP32RequestError } from "../esp32/ESP32Connection";
import { DeviceEvent } from "@sproot/common/esp32/Protocol";
import { IEventBus } from "../eventbus/IEventBus";

const PCA9685_ADDRESSES = Array.from(
  { length: 64 },
  (_, index) => `0x${(0x40 + index).toString(16).toUpperCase()}`,
);
const PCA9685_PINS = Array.from({ length: 16 }, (_, index) => index.toString());

class ESP32_PCA9685 extends MultiOutputBase {
  #esp32Connections: ESP32ConnectionRegistry;
  #disposed = false;
  #onEstablished = (subcontrollerId: number): void => {
    void this.#resyncSubcontrollerAsync(subcontrollerId);
  };

  constructor(
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    subcontrollersRepository: ISubcontrollersRepository,
    esp32Connections: ESP32ConnectionRegistry,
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
    this.#esp32Connections = esp32Connections;
    esp32Connections.on("established", this.#onEstablished);
  }

  async createOutputAsync(output: OutputConfiguration): Promise<OutputBase | undefined> {
    if (output.subcontrollerId == undefined) {
      this.logger.error("ESP32_PCA9685 output is missing subcontrollerId", outputLogFields(output));
      return undefined;
    }
    const subcontroller = (await this.subcontrollersRepository.getAllAsync()).find(
      (device) => device.id == output.subcontrollerId,
    );
    if (subcontroller == null) {
      this.logger.error(
        "ESP32_PCA9685 output references a non-existent subcontroller",
        outputLogFields(output),
      );
      return undefined;
    }

    if (!this.usedPins[output.subcontrollerId]) {
      this.usedPins[output.subcontrollerId] = {};
    }
    if (!(this.usedPins[output.subcontrollerId] as Record<string, string[]>)[output.address]) {
      (this.usedPins[output.subcontrollerId] as Record<string, string[]>)[output.address] = [];
    }

    this.outputs[output.id] = await ESP32_PCA9685Output.createInstanceAsync(
      output,
      subcontroller,
      this.eventBus,
      this.outputsRepository,
      this.outputActionsRepository,
      this.#esp32Connections,
      this.maxCacheSize,
      this.initialCacheLookback,
      this.cacheBucketMinutes,
      this.logger,
    );
    (this.usedPins[output.subcontrollerId] as Record<string, string[]>)[output.address]?.push(
      output.pin,
    );
    return this.outputs[output.id];
  }

  protected override getUsedPins(output: OutputBase): string[] | undefined {
    const usedPins = this.usedPins[output.subcontrollerId!] as Record<string, string[]> | undefined;
    return usedPins?.[output.address];
  }

  override async getAvailableDevices(
    address?: string,
    filterUsed: boolean = true,
    subcontrollerId?: number,
  ): Promise<AvailableDevice[]> {
    const subcontrollers = await this.subcontrollersRepository.getAllAsync();
    const relevantSubcontrollers = subcontrollerId
      ? subcontrollers.filter((device) => device.id === subcontrollerId)
      : subcontrollers;
    const addresses = address ? [address] : PCA9685_ADDRESSES;

    return relevantSubcontrollers.flatMap((device) => {
      const usedAddresses =
        (this.usedPins[device.id] as Record<string, string[]> | undefined) ?? {};

      return addresses
        .map((candidateAddress) => {
          const usedPins = usedAddresses[candidateAddress] ?? [];
          const availablePins = filterUsed
            ? PCA9685_PINS.filter((pin) => !usedPins.includes(pin))
            : [...PCA9685_PINS];

          return {
            alias: device.name,
            address: candidateAddress,
            pins: availablePins,
            subcontrollerId: device.id,
            externalId: null,
          };
        })
        .filter((availableDevice) => availableDevice.pins.length > 0);
    });
  }

  override async [Symbol.asyncDispose](): Promise<void> {
    this.#disposed = true;
    this.#esp32Connections.off("established", this.#onEstablished);
    for (const output of Object.values(this.outputs)) {
      await output[Symbol.asyncDispose]();
    }
  }

  /**
   * Clears every failsafe value on the device, then has each of its outputs send its failsafe value and current
   * value again, so the device keeps no failsafe value for an output deleted or moved while it was out of reach.
   */
  async #resyncSubcontrollerAsync(subcontrollerId: number): Promise<void> {
    try {
      await this.#esp32Connections.requestAsync(subcontrollerId, "pca9685FailsafeClear", {});
    } catch (error) {
      if (!(error instanceof ESP32RequestError && error.code === "unknown_op")) {
        this.logger.warn("Failed to clear the failsafe values on subcontroller", {
          "sproot.subcontroller.id": subcontrollerId,
          err: error,
        });
      }
    }
    if (this.#disposed) {
      return;
    }
    for (const output of Object.values(this.outputs)) {
      if (output instanceof ESP32_PCA9685Output && output.subcontroller.id === subcontrollerId) {
        void output.resyncAsync();
      }
    }
  }
}

/** The first wait before a failed resync is tried again; each later wait doubles, up to RESYNC_MAX_DELAY_MS. */
const RESYNC_INITIAL_DELAY_MS = 1000;
const RESYNC_MAX_DELAY_MS = 30000;

class ESP32_PCA9685Output extends OutputBase {
  subcontroller: Subcontroller;
  #esp32Connections: ESP32ConnectionRegistry;
  #resyncGeneration = 0;
  #endResyncWait: (() => void) | null = null;
  #disposed = false;
  #onEvent = (subcontrollerId: number, event: DeviceEvent): void => {
    if (
      subcontrollerId === this.subcontroller.id &&
      event.event === "outputsReset" &&
      parseInt(event.address, 16) === parseInt(this.outputData.address, 16)
    ) {
      this.logger.warn("PCA9685 reset; sending output again", {
        ...this.logFields,
        "sproot.subcontroller.name": this.subcontroller.name,
      });
      void this.resyncAsync();
    }
  };

  static async createInstanceAsync(
    output: OutputConfiguration,
    subcontroller: Subcontroller,
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    esp32Connections: ESP32ConnectionRegistry,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ): Promise<ESP32_PCA9685Output> {
    const esp32PCA9685Output = new ESP32_PCA9685Output(
      output,
      subcontroller,
      eventBus,
      outputsRepository,
      outputActionsRepository,
      esp32Connections,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );
    try {
      await esp32PCA9685Output.initializeAsync();
    } catch (error) {
      // Its listeners would keep driving the device. Nothing was sent to it, so disposal must not turn it off.
      esp32PCA9685Output.isDeviceShared = true;
      await esp32PCA9685Output[Symbol.asyncDispose]();
      throw error;
    }
    if (esp32PCA9685Output.#isConnected()) {
      void esp32PCA9685Output.resyncAsync();
    }
    return esp32PCA9685Output;
  }

  private constructor(
    output: OutputConfiguration,
    subcontroller: Subcontroller,
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    esp32Connections: ESP32ConnectionRegistry,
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
    this.subcontroller = subcontroller;
    this.#esp32Connections = esp32Connections;
    esp32Connections.on("event", this.#onEvent);
  }

  async executeStateAsync(forceExecution: boolean = false): Promise<void> {
    await this.#executeAsync(forceExecution);
  }

  /**
   * Sends the failsafe value and the current value to the device, as after a restart or a chip reset. A failure is
   * tried again with backoff until it succeeds, the session drops, or a newer resync starts.
   */
  async resyncAsync(): Promise<void> {
    const generation = ++this.#resyncGeneration;
    this.#endResyncWait?.();
    try {
      this.#pinNumber();
    } catch (error) {
      this.logger.error("Cannot resync ESP32 output", {
        ...this.logFields,
        err: error,
      });
      return;
    }
    let delayMs = RESYNC_INITIAL_DELAY_MS;
    while (!(await this.#trySyncAsync())) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, delayMs);
        this.#endResyncWait = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.#endResyncWait = null;
      if (this.#disposed || generation !== this.#resyncGeneration || !this.#isConnected()) {
        return;
      }
      this.logger.info(
        `Retrying the resync of ESP32 output ${this.id} after ${delayMs} ms.`,
        this.logFields,
      );
      delayMs = Math.min(delayMs * 2, RESYNC_MAX_DELAY_MS);
    }
  }

  override async resendAsync(): Promise<void> {
    if (this.#isConnected()) {
      void this.resyncAsync();
    }
  }

  override updateFailsafeValue(failsafeValue: number | null): void {
    super.updateFailsafeValue(failsafeValue);
    if (this.#isConnected()) {
      this.#sendFailsafeAsync(this.#deviceFailsafeValue()).catch((error) =>
        this.logger.error("Failed to send the failsafe value of output", {
          ...this.logFields,
          err: error,
        }),
      );
    }
  }

  /** Turns the channel off, as other outputs do on shutdown or delete, and clears its failsafe on the device. */
  override async [Symbol.asyncDispose](): Promise<void> {
    this.#disposed = true;
    this.#endResyncWait?.();
    this.#esp32Connections.off("event", this.#onEvent);
    await super[Symbol.asyncDispose]();
    if (this.isDeviceShared) {
      return;
    }
    try {
      await this.#setPCA9685ValueAsync(this.isInvertedPwm ? 100 : 0);
      await this.#sendFailsafeAsync(null);
    } catch (error) {
      this.logger.warn("Failed to turn off PCA9685 output", {
        ...this.logFields,
        err: error,
      });
    }
  }

  async #trySyncAsync(): Promise<boolean> {
    try {
      await this.#sendFailsafeAsync(this.#deviceFailsafeValue());
    } catch (error) {
      if (!(error instanceof ESP32RequestError && error.code === "unknown_op")) {
        this.logger.error("Failed to send the failsafe value of output", {
          ...this.logFields,
          err: error,
        });
        return false;
      }
    }
    return this.#executeAsync(true);
  }

  #executeAsync(forceExecution: boolean): Promise<boolean> {
    return this.executeStateHelperAsync(async (value) => {
      await this.#setPCA9685ValueAsync(value);
    }, forceExecution);
  }

  #isConnected(): boolean {
    return this.#esp32Connections.statusOf(this.subcontroller.id)?.state === "connected";
  }

  /** The failsafe value as the device writes it: inverted for an inverted output, and 0 or 100 for a non-PWM one. */
  #deviceFailsafeValue(): number | null {
    if (this.failsafeValue === null) {
      return null;
    }
    const value = this.isPwm ? Math.round(this.failsafeValue) : this.failsafeValue > 0 ? 100 : 0;
    return this.isInvertedPwm ? 100 - value : value;
  }

  #pinNumber(): number {
    const pin = Number(this.outputData.pin);
    if (!/^\d+$/.test(this.outputData.pin) || pin > 15) {
      throw new Error(`Invalid PCA9685 pin: ${this.outputData.pin}. Must be 0 to 15.`);
    }
    return pin;
  }

  async #sendFailsafeAsync(value: number | null): Promise<void> {
    await this.#esp32Connections.requestAsync(this.subcontroller.id, "pca9685Failsafe", {
      address: this.outputData.address,
      pin: this.#pinNumber(),
      value,
    });
  }

  async #setPCA9685ValueAsync(value: number): Promise<void> {
    await this.#esp32Connections.requestAsync(this.subcontroller.id, "pca9685Write", {
      address: this.outputData.address,
      pin: this.#pinNumber(),
      value: Math.round(value),
    });
  }
}

export { ESP32_PCA9685, ESP32_PCA9685Output };
