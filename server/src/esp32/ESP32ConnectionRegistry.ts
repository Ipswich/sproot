import { EventEmitter } from "node:events";
import { detachFromTrace } from "../telemetry/Spans";
import winston from "winston";

import { DeviceEvent, Op, OpParams, OpResult } from "@sproot/common/esp32/Protocol";
import { ConnectionStatus } from "@sproot/common/esp32/ConnectionStatus";
import { FirmwareUpdateStatus } from "@sproot/common/esp32/FirmwareUpdate";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { ISubcontrollersRepository } from "../database/repositories/subcontrollers/ISubcontrollersRepository";
import { ConnectionTiming, ESP32Connection, ESP32RequestError } from "./ESP32Connection";
import {
  observeSubcontrollerConnections,
  observeSubcontrollerFirmware,
} from "../telemetry/SystemMetrics";

const OLD_FIRMWARE_PROBE_TIMEOUT_MS = 2000;

export interface ESP32ConnectionRegistryOptions {
  timing?: Partial<ConnectionTiming>;
  createWebSocket?: (url: string) => WebSocket;
  probeOldFirmwareAsync?: (address: string) => Promise<boolean>;
}

/** Firmware from before the encrypted connection answers `GET /ping` with `{"status":"pong"}`. */
export async function probeOldFirmwareAsync(address: string): Promise<boolean> {
  try {
    const response = await fetch(`http://${address}/ping`, {
      signal: AbortSignal.timeout(OLD_FIRMWARE_PROBE_TIMEOUT_MS),
    });
    if (!response.ok) {
      return false;
    }
    const body = (await response.json()) as { status?: unknown };
    return body.status === "pong";
  } catch {
    return false;
  }
}

/**
 * One ESP32Connection per ESP32 subcontroller, keyed by subcontroller id. Re-emits each connection's
 * `established` and `event` events with the subcontroller id first.
 *
 * Rebuilds and removals of one subcontroller run one at a time, in the order they were called.
 */
export class ESP32ConnectionRegistry extends EventEmitter implements AsyncDisposable {
  #repository: ISubcontrollersRepository;
  #resolveAddress: (hostName: string) => string | null;
  #logger: winston.Logger;
  #options: ESP32ConnectionRegistryOptions;
  #connections = new Map<number, ESP32Connection>();
  #queues = new Map<number, Promise<void>>();
  #disposed = false;
  #stopObservingMetrics: () => void;

  constructor(
    repository: ISubcontrollersRepository,
    resolveAddress: (hostName: string) => string | null,
    logger: winston.Logger,
    options: ESP32ConnectionRegistryOptions = {},
  ) {
    super();
    // Every ESP32 output listens for `established` and `event`.
    this.setMaxListeners(0);
    const stopObservingConnections = observeSubcontrollerConnections(() =>
      [...this.#connections].map(([id, connection]) => [id, connection.status.state]),
    );
    const stopObservingFirmware = observeSubcontrollerFirmware(() =>
      [...this.#connections].map(([id, connection]) => [id, connection.firmwareVersion]),
    );
    this.#stopObservingMetrics = () => {
      stopObservingConnections();
      stopObservingFirmware();
    };
    this.#repository = repository;
    this.#resolveAddress = resolveAddress;
    this.#logger = logger;
    this.#options = options;
  }

  async initializeAsync(): Promise<this> {
    for (const subcontroller of await this.#repository.getAllAsync()) {
      this.#create(subcontroller);
    }
    return this;
  }

  get(subcontrollerId: number): ESP32Connection | undefined {
    return this.#connections.get(subcontrollerId);
  }

  statusOf(subcontrollerId: number): ConnectionStatus | undefined {
    return this.#connections.get(subcontrollerId)?.status;
  }

  updateStatusOf(subcontrollerId: number): FirmwareUpdateStatus | undefined {
    return this.#connections.get(subcontrollerId)?.updateStatus;
  }

  /** Starts sending a firmware image through the subcontroller's connection. See ESP32Connection.startUpdateAsync. */
  async startUpdateAsync(
    subcontrollerId: number,
    image: Buffer,
    expected: { size: number; sha256: string },
    version: string,
  ): Promise<void> {
    return this.#require(subcontrollerId).startUpdateAsync(image, expected, version);
  }

  async requestAsync<O extends Op>(
    subcontrollerId: number,
    op: O,
    params: OpParams<O>,
  ): Promise<OpResult<O>> {
    return this.#require(subcontrollerId).requestAsync(op, params);
  }

  /** Replaces a subcontroller's connection with one built from its current row, or removes it when it is gone. */
  async rebuildAsync(subcontrollerId: number): Promise<void> {
    return this.#enqueueAsync(subcontrollerId, async () => {
      await this.#closeAsync(subcontrollerId);
      const subcontroller = (await this.#repository.getAllAsync()).find(
        (device) => device.id === subcontrollerId,
      );
      if (subcontroller && !this.#disposed) {
        this.#create(subcontroller);
      }
    });
  }

  /**
   * Closes a subcontroller's connection for good. A connected device first has its failsafe values cleared, since
   * it keeps them across restarts and would otherwise keep applying them with no Sproot to answer to.
   */
  async removeAsync(subcontrollerId: number): Promise<void> {
    return this.#enqueueAsync(subcontrollerId, async () => {
      await this.#clearFailsafeAsync(subcontrollerId);
      await this.#closeAsync(subcontrollerId);
    });
  }

  async [Symbol.asyncDispose](): Promise<void> {
    this.#disposed = true;
    this.#stopObservingMetrics();
    await Promise.allSettled(this.#queues.values());
    const connections = [...this.#connections.values()];
    this.#connections.clear();
    await Promise.all(connections.map((connection) => connection[Symbol.asyncDispose]()));
    this.removeAllListeners();
  }

  async #enqueueAsync(subcontrollerId: number, work: () => Promise<void>): Promise<void> {
    const previous = this.#queues.get(subcontrollerId) ?? Promise.resolve();
    const next = previous.then(work);
    const tail = next.catch(() => {});
    this.#queues.set(subcontrollerId, tail);
    try {
      await next;
    } finally {
      if (this.#queues.get(subcontrollerId) === tail) {
        this.#queues.delete(subcontrollerId);
      }
    }
  }

  /** Firmware without `pca9685FailsafeClear` answers `unknown_op`; it keeps failsafe values only until it restarts. */
  async #clearFailsafeAsync(subcontrollerId: number): Promise<void> {
    const connection = this.#connections.get(subcontrollerId);
    if (connection?.status.state !== "connected") {
      return;
    }
    try {
      await connection.requestAsync("pca9685FailsafeClear", {});
    } catch (error) {
      if (!(error instanceof ESP32RequestError && error.code === "unknown_op")) {
        this.#logger.warn(
          `ESP32 ${connection.hostName}: failed to clear its failsafe values on removal: ` +
            (error as Error).message,
          { "sproot.subcontroller.id": subcontrollerId, err: error },
        );
      }
    }
  }

  async #closeAsync(subcontrollerId: number): Promise<void> {
    const connection = this.#connections.get(subcontrollerId);
    if (connection) {
      this.#connections.delete(subcontrollerId);
      await connection[Symbol.asyncDispose]();
    }
  }

  #require(subcontrollerId: number): ESP32Connection {
    const connection = this.#connections.get(subcontrollerId);
    if (!connection) {
      throw new ESP32RequestError(
        "not_connected",
        `subcontroller ${subcontrollerId} has no ESP32 connection`,
      );
    }
    return connection;
  }

  #create(subcontroller: SDBSubcontroller): void {
    if (subcontroller.type !== "ESP32") {
      return;
    }
    const connection = new ESP32Connection({
      id: subcontroller.id,
      hostName: subcontroller.hostName,
      deviceKey: subcontroller.deviceKey,
      pendingDeviceKey: subcontroller.pendingDeviceKey,
      resolveAddress: () => this.#resolveAddress(subcontroller.hostName),
      promotePendingKeyAsync: async (pendingDeviceKey) =>
        (await this.#repository.promotePendingDeviceKeyAsync(subcontroller.id, pendingDeviceKey)) >
        0,
      probeOldFirmwareAsync: this.#options.probeOldFirmwareAsync ?? probeOldFirmwareAsync,
      logger: this.#logger,
      ...(this.#options.timing ? { timing: this.#options.timing } : {}),
      ...(this.#options.createWebSocket ? { createWebSocket: this.#options.createWebSocket } : {}),
    });
    connection.on("established", () => this.emit("established", subcontroller.id));
    connection.on("event", (event: DeviceEvent) => this.emit("event", subcontroller.id, event));
    this.#connections.set(subcontroller.id, connection);
    detachFromTrace(() => connection.start());
  }
}
