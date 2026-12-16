import { EventEmitter } from "node:events";
import winston from "winston";

import { Op, OpParams, OpResult } from "@sproot/common/esp32/Protocol";
import { ConnectionStatus } from "@sproot/common/esp32/ConnectionStatus";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { ISubcontrollersRepository } from "../database/repositories/subcontrollers/ISubcontrollersRepository";
import { ConnectionTiming, ESP32Connection, ESP32RequestError } from "./ESP32Connection";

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
 * `established` event as `established` with the subcontroller id.
 */
export class ESP32ConnectionRegistry extends EventEmitter implements AsyncDisposable {
  #repository: ISubcontrollersRepository;
  #resolveAddress: (hostName: string) => string | null;
  #logger: winston.Logger;
  #options: ESP32ConnectionRegistryOptions;
  #connections = new Map<number, ESP32Connection>();

  constructor(
    repository: ISubcontrollersRepository,
    resolveAddress: (hostName: string) => string | null,
    logger: winston.Logger,
    options: ESP32ConnectionRegistryOptions = {},
  ) {
    super();
    // Every ESP32 output listens for `established`.
    this.setMaxListeners(0);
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

  async requestAsync<O extends Op>(
    subcontrollerId: number,
    op: O,
    params: OpParams<O>,
  ): Promise<OpResult<O>> {
    const connection = this.#connections.get(subcontrollerId);
    if (!connection) {
      throw new ESP32RequestError(
        "not_connected",
        `subcontroller ${subcontrollerId} has no ESP32 connection`,
      );
    }
    return connection.requestAsync(op, params);
  }

  /** Replaces a subcontroller's connection with one built from its current row, or removes it when it is gone. */
  async rebuildAsync(subcontrollerId: number): Promise<void> {
    await this.removeAsync(subcontrollerId);
    const subcontroller = (await this.#repository.getAllAsync()).find(
      (device) => device.id === subcontrollerId,
    );
    if (subcontroller) {
      this.#create(subcontroller);
    }
  }

  async removeAsync(subcontrollerId: number): Promise<void> {
    const connection = this.#connections.get(subcontrollerId);
    if (connection) {
      this.#connections.delete(subcontrollerId);
      await connection[Symbol.asyncDispose]();
    }
  }

  async [Symbol.asyncDispose](): Promise<void> {
    const connections = [...this.#connections.values()];
    this.#connections.clear();
    await Promise.all(connections.map((connection) => connection[Symbol.asyncDispose]()));
    this.removeAllListeners();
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
    this.#connections.set(subcontroller.id, connection);
    connection.start();
  }
}
