import { Client, Plug } from "tplink-smarthome-api";
import { OutputBase, outputLogFields } from "./base/OutputBase";
import { SDBOutput } from "@sproot/common/database/SDBOutput";
import type { IOutputsRepository } from "../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../database/repositories/automations/actions/IOutputActionsRepository";
import type { ISubcontrollersRepository } from "../database/repositories/subcontrollers/ISubcontrollersRepository";
import winston from "winston";
import { MultiOutputBase } from "./base/MultiOutputBase";
import { PowerReadings, WattsReading } from "./base/PowerReadings";
import { AvailableDevice } from "@sproot/common/outputs/AvailableDevice";
import { ControlMode, OutputPower, OutputPowerValues } from "@sproot/common/outputs/IOutputBase";
import { EventEmitter } from "events";
import { toDbDate } from "../utils/dateUtils";
import { IEventBus } from "../eventbus/IEventBus";
import { settleAllAsync } from "../utils/settleAll";
import { NoAnswerError, TPLinkConnections } from "./TPLinkConnection";
import { MeteredPlug, TPLinkMeterRounds } from "./TPLinkMeterRounds";

/** A power change waits for a read in progress on the same device, so this also limits that wait. */
const POWER_READ_TIMEOUT_MS = 800;
const POWER_CHANGE_TIMEOUT_MS = 800;
const POWER_CHANGE_ATTEMPTS = 3;

/** What an output stores as its pin: the outlet's id, or the device's when it has a single outlet. */
function outletIdOf(plug: Plug): string {
  return plug.childId ?? plug.deviceId;
}

class TPLinkSmartPlugs extends MultiOutputBase<string[]> {
  readonly plugRegistry = new PlugRegistry();
  readonly initializingPlugs: Record<string, string[]> = {};
  #client: Client;
  #connections: TPLinkConnections;
  #meterRounds = new Map<string, TPLinkMeterRounds>();
  #discoveryTarget: string;

  constructor(
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    subcontrollersRepository: ISubcontrollersRepository,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
    connectionTimeout: number = 5000,
    discoveryTarget: string = "255.255.255.255",
  ) {
    super(
      eventBus,
      outputsRepository,
      outputActionsRepository,
      subcontrollersRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      undefined,
      logger,
    );
    this.#discoveryTarget = discoveryTarget;
    this.#connections = new TPLinkConnections(connectionTimeout);
    this.#client = new Client();

    this.#client.on("plug-new", (plug: Plug) => {
      this.#connections.route(plug);
      this.plugRegistry.register(plug);
    });
    this.#client.on("plug-online", (plug: Plug) => {
      this.plugRegistry.register(plug);
    });
    this.#client.on("plug-offline", (plug: Plug) => {
      this.plugRegistry.unregister(outletIdOf(plug));
    });

    this.#client.on("error", (error: unknown) => {
      this.logger.error("TPLink Smart Plug client error", { err: error });
    });
    this.#client.on("discovery-invalid", (error: unknown) => {
      this.logger.error("TPLink Smart Plug client error", { err: error });
    });
    this.#client.startDiscovery({ deviceTypes: ["plug"], broadcast: this.#discoveryTarget });
  }

  getHosts(): string[] {
    return [...new Set(this.plugRegistry.getAll().map((plug) => plug.host))];
  }

  async getAvailableDevices(host?: string, filterUsed: boolean = true): Promise<AvailableDevice[]> {
    let plugs = this.plugRegistry.getAll();

    if (host != undefined) {
      plugs = plugs.filter((plug) => plug.host == host);
    }

    if (filterUsed) {
      plugs = plugs.filter((plug) => {
        const usedForHost = Array.isArray(this.usedPins[plug.host])
          ? (this.usedPins[plug.host] as string[])
          : [];
        return !usedForHost.includes(outletIdOf(plug));
      });
    }

    return plugs.map((plug) => ({
      alias: plug.alias,
      address: plug.host,
      pins: null,
      subcontrollerId: null,
      externalId: outletIdOf(plug),
    }));
  }

  async createOutputAsync(output: SDBOutput): Promise<OutputBase | undefined> {
    if (this.initializingPlugs[output.address]?.includes(output.pin)) {
      this.logger.warn(
        "TPLink Smart Plug is already being initialized. Skipping creation.",
        outputLogFields(output),
      );
      return undefined;
    }
    try {
      this.initializingPlugs[output.address] ??= [];
      this.initializingPlugs[output.address]?.push(output.pin);

      if (!this.boardRecord[output.address]) {
        this.boardRecord[output.address] = [output.pin];
        this.usedPins[output.address] = [];
      }

      this.outputs[output.id] = await TPLinkPlug.createInstanceAsync(
        this.plugRegistry,
        this.#connections,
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
    } catch (error) {
      this.logger.error("Error creating TPLink Smart Plug output", {
        ...outputLogFields(output),
        "sproot.output.name": output.name,
        err: error,
      });
    } finally {
      this.initializingPlugs[output.address] = this.initializingPlugs[output.address]!.filter(
        (pin) => pin !== output.pin,
      );
    }
    return this.outputs[output.id];
  }

  /** Follows a plug to the address its device now has. The outlet stays the same. */
  updateAddress(output: TPLinkPlug, address: string): void {
    this.freePin(output);
    output.address = address;
    this.boardRecord[address] ??= [output.pin];
    ((this.usedPins[address] ??= []) as string[]).push(output.pin);
  }

  /** Reads each device's meters in turn, and different devices at the same time. */
  override async updatePowerAsync(): Promise<void> {
    const plugsByHost = new Map<string, MeteredPlug[]>();
    for (const output of Object.values(this.outputs) as TPLinkPlug[]) {
      const host = output.meteredHost;
      if (host !== null) {
        plugsByHost.set(host, [...(plugsByHost.get(host) ?? []), output]);
      }
    }
    await settleAllAsync(
      [...plugsByHost].map(([host, plugs]) => this.#meterRoundsOf(host).runAsync(plugs)),
      "Could not read the power of every TPLink Smart Plug",
    );
  }

  #meterRoundsOf(host: string): TPLinkMeterRounds {
    let rounds = this.#meterRounds.get(host);
    if (!rounds) {
      rounds = new TPLinkMeterRounds(this.#connections.get(host));
      this.#meterRounds.set(host, rounds);
    }
    return rounds;
  }

  /** Waits for the commands that turn plugs off, because the process may exit right after. */
  override async [Symbol.asyncDispose](): Promise<void> {
    for (const output of Object.values(this.outputs)) {
      await output[Symbol.asyncDispose]();
    }
    this.plugRegistry.removeAllListeners();
    this.#client.removeAllListeners();
    this.#client.stopDiscovery();
    await this.#connections.closeAsync();
  }
}

class TPLinkPlug extends OutputBase implements MeteredPlug {
  plugRegistry: PlugRegistry;
  readonly #connections: TPLinkConnections;
  tplinkPlug: Plug | undefined;
  #powerUpdateEventRunning = false;
  #failedPowerChange: { value: number; failedAt: number } | null = null;
  readonly #powerReadings = new PowerReadings();
  #failedPowerReads = 0;
  /** Undefined until the plug is first discovered, unless it has recorded power before. */
  #hasMeter: boolean | undefined;
  /** False until the saved state is loaded and, for an output in a group, replaced by the group's. */
  #isStateReady = false;
  /** True once the output is moving away or disposed of, from when only a turn-off may reach the outlet. */
  #isReleased = false;
  /** The power state being sent, until the outlet has answered. */
  #sendingPowerState: boolean | null = null;

  static async createInstanceAsync(
    plugRegistry: PlugRegistry,
    connections: TPLinkConnections,
    output: SDBOutput,
    eventBus: IEventBus,
    outputsRepository: IOutputsRepository,
    outputActionsRepository: IOutputActionsRepository,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ): Promise<TPLinkPlug> {
    const tplinkSmartPlug = new TPLinkPlug(
      plugRegistry,
      connections,
      output,
      eventBus,
      outputsRepository,
      outputActionsRepository,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );
    try {
      return await tplinkSmartPlug.initializeAsync();
    } catch (error) {
      // Its listeners would keep driving the device. Nothing was sent to it, so disposal must not turn it off.
      tplinkSmartPlug.isDeviceShared = true;
      await tplinkSmartPlug[Symbol.asyncDispose]();
      throw error;
    }
  }

  private constructor(
    plugRegistry: PlugRegistry,
    connections: TPLinkConnections,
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
    this.plugRegistry = plugRegistry;
    this.#connections = connections;

    const existingPlug = this.plugRegistry.get(output.pin);
    if (existingPlug) {
      this.#attach(existingPlug);
    }

    this.plugRegistry.on("registered", this.#onPlugAdded);
    this.plugRegistry.on("unregistered", this.#onPlugRemoved);
  }

  protected override async initializeAsync(): Promise<this> {
    await super.initializeAsync();
    if (this.#hasMeter === undefined && (await this.#hasPowerHistoryAsync())) {
      this.#hasMeter ??= true;
    }
    if (this.parentOutputId == null) {
      this.#isStateReady = true;
      void this.#restoreValueAsync();
    }
    return this;
  }

  override async updateControlModeAsync(controlMode: ControlMode): Promise<void> {
    await super.updateControlModeAsync(controlMode);
    if (!this.#isStateReady) {
      this.#isStateReady = true;
      await this.#restoreValueAsync();
    }
  }

  /** Switches the plug to the manual value when its relay does not match, or to an automatic value it has not got. */
  async #restoreValueAsync(): Promise<void> {
    if (!this.tplinkPlug || !this.#isStateReady) {
      return;
    }
    if (this.controlMode === ControlMode.manual) {
      this.confirmDeviceValue(this.tplinkPlug.relayState ? 100 : 0);
    }
    await this.executeStateAsync();
  }

  async #hasPowerHistoryAsync(): Promise<boolean> {
    try {
      return await this.outputsRepository.hasPowerHistoryAsync(this.id);
    } catch (err) {
      this.logger.error("Failed to check whether a TPLink Smart Plug has recorded power", {
        ...this.logFields,
        err,
      });
      return false;
    }
  }

  async executeStateAsync(forceExecution: boolean = false): Promise<void> {
    if (this.#isReleased) {
      return;
    }
    if (!this.tplinkPlug) {
      this.logger.error(
        "TPLink Smart Plug is not currently registered. Cannot execute state.",
        this.logFields,
      );
      if (forceExecution) {
        this.state.updateLastState(null);
      }
      return;
    }
    const { value } = this;
    const failure = this.#failedPowerChange;
    // Automations send their value every second, which would keep a struggling device from recovering.
    const isRetry =
      !forceExecution &&
      this.controlMode === ControlMode.automatic &&
      failure?.value === value &&
      this.state.lastValue === null;
    if (isRetry && !this.#connections.get(this.tplinkPlug.host).claimRetry(failure.failedAt)) {
      return;
    }

    let sentValue = value;
    const isApplied = await this.executeStateHelperAsync((newValue) => {
      sentValue = this.value;
      const isSameRetry = isRetry && sentValue === value;
      return this.#setPowerStateAsync(!!newValue, isSameRetry ? 1 : POWER_CHANGE_ATTEMPTS);
    }, forceExecution);
    this.#failedPowerChange = isApplied ? null : { value: sentValue, failedAt: Date.now() };
  }

  /** Throws when every attempt fails. */
  async #setPowerStateAsync(
    isOn: boolean,
    attempts: number = POWER_CHANGE_ATTEMPTS,
  ): Promise<void> {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (isOn && this.#isReleased) {
        return;
      }
      this.#sendingPowerState = isOn;
      try {
        if (await this.tplinkPlug!.setPowerState(isOn, { timeout: POWER_CHANGE_TIMEOUT_MS })) {
          return;
        }
      } catch (error) {
        this.logger.error("Error setting power state for TPLink Smart Plug. Retrying...", {
          ...this.logFields,
          err: error,
        });
      } finally {
        this.#sendingPowerState = null;
      }
    }
    throw new Error(
      `Failed to set power state for TPLink Smart Plug ${this.id} after ${attempts} attempts.`,
    );
  }

  /** An outlet keeps its id when its device gets another address. */
  override isSameDevice(saved: Pick<SDBOutput, "model" | "pin">): boolean {
    return this.model === saved.model && this.pin === saved.pin;
  }

  override get power(): OutputPower | null {
    return this.#hasMeter === false ? null : this.#powerReadings.current;
  }

  override get isMeterUnknown(): boolean {
    return this.#hasMeter === undefined;
  }

  override get latestWatts(): WattsReading | null {
    const latest = this.#hasMeter === false ? null : this.#powerReadings.latestWatts;
    return latest && { ...latest, isSettled: this.isAfterSwitch(latest.readAt) };
  }

  override get minutePower(): OutputPowerValues {
    return this.#powerReadings.minuteAverage;
  }

  override closePowerMinute(): void {
    this.#powerReadings.closeMinute();
  }

  /** The address to read the meter at, or null while there is no meter to read. */
  get meteredHost(): string | null {
    return this.tplinkPlug && this.#hasMeter ? this.tplinkPlug.host : null;
  }

  async readPowerAsync(): Promise<boolean> {
    const plug = this.tplinkPlug;
    if (!plug || !this.#hasMeter) {
      return true;
    }

    try {
      await plug.emeter.getRealtime({ timeout: POWER_READ_TIMEOUT_MS });
      const { power, voltage, current } = plug.emeter.realtime;
      if (power === undefined && voltage === undefined && current === undefined) {
        throw new Error("The meter returned no power, voltage or current");
      }
      this.#powerReadings.add({
        watts: power ?? null,
        volts: voltage ?? null,
        amps: current ?? null,
      });
    } catch (error) {
      if (this.#failedPowerReads === 0) {
        this.logger.warn("TPLink Smart Plug stopped answering power reads", {
          ...this.logFields,
          err: error,
        });
      }
      this.#failedPowerReads++;
      return !(error instanceof NoAnswerError);
    }

    if (this.#failedPowerReads > 0) {
      this.logger.info(
        `TPLink Smart Plug is answering power reads again after ${this.#failedPowerReads} failed`,
        this.logFields,
      );
      this.#failedPowerReads = 0;
    }
    return true;
  }

  /** Turns the outlet off in both control modes, since Sproot stops controlling it, and waits for it. */
  override async turnOffBeforeMoveAsync(): Promise<void> {
    this.#isReleased = true;
    if (!this.tplinkPlug) {
      return;
    }
    this.#stopListening(this.tplinkPlug);
    try {
      await this.#setPowerStateAsync(false);
    } catch (err) {
      this.logger.error("Could not turn off the TPLink Smart Plug that the output moved from", {
        ...this.logFields,
        err,
      });
    }
  }

  override async [Symbol.asyncDispose](): Promise<void> {
    const isTurnedOffForMove = this.#isReleased;
    this.#isReleased = true;
    await super[Symbol.asyncDispose]();
    this.plugRegistry.off("registered", this.#onPlugAdded);
    this.plugRegistry.off("unregistered", this.#onPlugRemoved);
    if (this.tplinkPlug) {
      this.#stopListening(this.tplinkPlug);
    }

    if (this.controlMode == ControlMode.automatic && !this.isDeviceShared && !isTurnedOffForMove) {
      this.tplinkPlug?.setPowerState(false, { timeout: POWER_CHANGE_TIMEOUT_MS }).catch(() => {
        this.logger.error("Disposal error turning off TPLink Smart Plug", this.logFields);
      });
    }
  }

  #onPowerOn = () => this.#handlePowerEventAsync(true);
  #onPowerOff = () => this.#handlePowerEventAsync(false);
  /** The library emits this for every state the device reports, changed or not. */
  #onPowerUpdate = (isOn: boolean) => {
    if (this.#sendingPowerState === null) {
      this.settleAfterFailedWrite(isOn);
    }
  };

  /** The library also emits a power event for each change that Sproot makes. */
  async #handlePowerEventAsync(isOn: boolean): Promise<void> {
    if (this.#sendingPowerState !== isOn) {
      await this.#powerUpdateFunctionAsync(isOn);
    }
  }

  #onPlugAdded = (plug: Plug) => {
    if (outletIdOf(plug) !== this.pin) {
      return;
    }
    this.#attach(plug);
    void this.#restoreValueAsync();
  };

  #onPlugRemoved = (plug: Plug) => {
    if (outletIdOf(plug) !== this.pin) {
      return;
    }
    this.#detach(plug);
  };

  #attach(plug: Plug) {
    this.tplinkPlug = plug;
    this.#hasMeter = plug.supportsEmeter;
    this.#failedPowerChange = null;
    plug.on("power-on", this.#onPowerOn);
    plug.on("power-off", this.#onPowerOff);
    plug.on("power-update", this.#onPowerUpdate);
  }

  /** Leaves the listeners of other outputs on the same outlet in place. */
  #stopListening(plug: Plug) {
    plug.off("power-on", this.#onPowerOn);
    plug.off("power-off", this.#onPowerOff);
    plug.off("power-update", this.#onPowerUpdate);
  }

  #detach(plug: Plug) {
    this.#stopListening(plug);
    if (this.tplinkPlug === plug) {
      this.tplinkPlug = undefined;
    }
  }

  /**
   * Handles a change in the plug's power. In manual it becomes the manual state, and in automatic
   * Sproot's own state is sent again.
   */
  async #powerUpdateFunctionAsync(value: boolean): Promise<void> {
    if (this.#powerUpdateEventRunning) {
      this.logger.debug(
        `TPLink Smart Plug {id: ${this.id}, pin: ${this.pin}} is already processing a power update event. ` +
          `Ignoring duplicate event for state ${value ? 100 : 0}.`,
      );
      return;
    }
    let retryCount = 0;
    this.#powerUpdateEventRunning = true;
    this.confirmDeviceValue(value ? 100 : 0);
    while (retryCount < 3) {
      retryCount++;
      try {
        if (this.controlMode == ControlMode.manual) {
          this.logger.info(
            `TPLink Smart Plug {id: ${this.id}} state change detected. Updating manual state to ${value ? 100 : 0} to reflect this.`,
          );
          await this.state.setNewStateAsync({
            value: value ? 100 : 0,
            controlMode: ControlMode.manual,
            logTime: toDbDate(),
          });
        } else {
          this.logger.info(
            `TPLink Smart Plug {id: ${this.id}} state change detected. Overwriting external { state: ${value ? 100 : 0} } with internal { state: ${this.value} }. This may be redundant, but better safe than sorry.`,
          );
          await this.executeStateAsync(true);
        }
        break;
      } catch (error) {
        this.logger.error("Error updating state for TPLink Smart Plug. Retrying...", {
          ...this.logFields,
          "sproot.output.retry_count": retryCount,
          err: error,
        });
      }
    }
    this.#powerUpdateEventRunning = false;
    if (retryCount >= 3) {
      this.logger.error(
        "POTENTIAL STATE MISMATCH DETECTED! TPLink Smart Plug failed to update from power update event after 3 tries!",
        this.logFields,
      );
    }
  }
}

class PlugRegistry extends EventEmitter {
  private plugs = new Map<string, Plug>();

  register(plug: Plug) {
    const outletId = outletIdOf(plug);
    if (this.plugs.has(outletId)) {
      return;
    }

    this.plugs.set(outletId, plug);
    this.emit("registered", plug);
  }

  unregister(outletId: string) {
    const plug = this.plugs.get(outletId);
    if (!plug) {
      return;
    }

    this.plugs.delete(outletId);
    this.emit("unregistered", plug);
  }

  get(outletId: string): Plug | undefined {
    return this.plugs.get(outletId);
  }

  getAll(): Plug[] {
    return Array.from(this.plugs.values());
  }
}

export { TPLinkSmartPlugs, TPLinkPlug };
