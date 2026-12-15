import { EventEmitter } from "node:events";
import winston from "winston";

import {
  DEVICE_KEY_BYTES,
  DEVICE_WEBSOCKET_PATH,
  DeviceEvent,
  ErrorCode,
  MAX_MESSAGE_ID,
  NOISE_PROLOGUE,
  Op,
  OpParams,
  OpResult,
} from "@sproot/common/esp32/Protocol";
import { parseDeviceMessage } from "@sproot/common/esp32/ProtocolValidation";
import { ConnectionState, ConnectionStatus } from "@sproot/common/esp32/ConnectionStatus";
import { FirmwareUpdateState, FirmwareUpdateStatus } from "@sproot/common/esp32/FirmwareUpdate";
import { CipherState, HandshakeState } from "./Noise";

export interface ConnectionTiming {
  /** How long the WebSocket may take to open. */
  connectTimeoutMs: number;
  /** How long the device may take to answer the handshake; it takes about 300 ms. */
  handshakeTimeoutMs: number;
  requestTimeoutMs: number;
  /** The interval of the encrypted `ping` that keeps the device's 20 s session timeout from closing the session. */
  heartbeatIntervalMs: number;
  reconnectInitialMs: number;
  reconnectMaxMs: number;
  /** How long an update may go without an `updateProgress` or `updateFinished` event before Sproot marks it failed. */
  updateStallTimeoutMs: number;
}

export const DEFAULT_CONNECTION_TIMING: ConnectionTiming = {
  connectTimeoutMs: 5000,
  handshakeTimeoutMs: 3000,
  requestTimeoutMs: 5000,
  heartbeatIntervalMs: 5000,
  reconnectInitialMs: 1000,
  reconnectMaxMs: 30000,
  updateStallTimeoutMs: 60000,
};

/** Why a request failed: an error code from the device, or a failure on Sproot's side. */
export type RequestFailure =
  ErrorCode | "timeout" | "disconnected" | "not_connected" | "invalid_reply";

export class ESP32RequestError extends Error {
  constructor(
    readonly code: RequestFailure,
    message: string,
  ) {
    super(message);
    this.name = "ESP32RequestError";
  }
}

export interface ESP32ConnectionOptions {
  id: number;
  hostName: string;
  /** Keys as 64 hex characters. */
  deviceKey: string | null;
  pendingDeviceKey: string | null;
  /** Returns the device's address, such as "192.168.1.50", or null when it does not resolve. */
  resolveAddress: () => string | null;
  /** Stores the pending key as the device key. Returns false when another adoption replaced it first. */
  promotePendingKeyAsync: (pendingDeviceKey: string) => Promise<boolean>;
  /** Returns true when the address answers `GET /ping`, as firmware from before the encrypted connection does. */
  probeOldFirmwareAsync: (address: string) => Promise<boolean>;
  logger: winston.Logger;
  timing?: Partial<ConnectionTiming>;
  createWebSocket?: (url: string) => WebSocket;
}

interface PendingRequest {
  op: Op;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface Session {
  ws: WebSocket;
  send: CipherState;
  receive: CipherState;
}

interface Attempt {
  ws: WebSocket;
  address: string;
  key: string;
  opened: boolean;
  handshake: HandshakeState | null;
  session: Session | null;
  /** Set when the device refused the handshake or its reply failed to decrypt, so the next attempt tries the other key. */
  keyRejected: boolean;
  timer: NodeJS.Timeout | null;
}

const PROLOGUE = Buffer.from(NOISE_PROLOGUE, "utf8");
const CLOSE_POLICY_VIOLATION = 1008;
const CLOSE_BY_SPROOT = 4000;

function isKey(value: string | null): value is string {
  return value != null && new RegExp(`^[0-9a-fA-F]{${DEVICE_KEY_BYTES * 2}}$`).test(value);
}

/**
 * Sproot's connection to one ESP32: a WebSocket to `ws://<device>/api/ws`, a Noise handshake as the initiator, then
 * JSON requests matched to replies by id. It sends an encrypted heartbeat, reconnects with backoff, and tries a
 * pending key from adoption before the current key, promoting the pending key once a handshake succeeds with it.
 *
 * Emits `status` (ConnectionStatus), `established` after each new handshake and `hello`, `event` (DeviceEvent), and
 * `update` (FirmwareUpdateStatus) when a firmware update changes state or reports progress.
 */
export class ESP32Connection extends EventEmitter {
  readonly id: number;
  readonly hostName: string;
  #deviceKey: string | null;
  #pendingDeviceKey: string | null;
  #options: ESP32ConnectionOptions;
  #timing: ConnectionTiming;
  #logger: winston.Logger;
  #status: ConnectionStatus;
  #attempt: Attempt | null = null;
  #session: Session | null = null;
  #pending = new Map<number, PendingRequest>();
  #nextId = 1;
  #keyIndex = 0;
  #reconnects = 0;
  #reconnectTimer: NodeJS.Timeout | null = null;
  #heartbeatTimer: NodeJS.Timeout | null = null;
  #disposed = false;
  #update: FirmwareUpdateStatus = { state: "idle", since: new Date().toISOString() };
  #updateStallTimer: NodeJS.Timeout | null = null;

  constructor(options: ESP32ConnectionOptions) {
    super();
    this.id = options.id;
    this.hostName = options.hostName;
    this.#deviceKey = isKey(options.deviceKey) ? options.deviceKey : null;
    this.#pendingDeviceKey = isKey(options.pendingDeviceKey) ? options.pendingDeviceKey : null;
    this.#options = options;
    this.#timing = { ...DEFAULT_CONNECTION_TIMING, ...options.timing };
    this.#logger = options.logger;
    this.#status = { state: "connecting", since: new Date().toISOString() };
  }

  get status(): ConnectionStatus {
    return { ...this.#status };
  }

  get updateStatus(): FirmwareUpdateStatus {
    return { ...this.#update };
  }

  /**
   * Sends the `update` op and resolves once the device accepts it; the download runs on the device afterwards and
   * reports through `updateStatus`. Rejects with an ESP32RequestError, such as `busy` while an update is running.
   */
  async startUpdateAsync(params: OpParams<"update">, version: string): Promise<void> {
    await this.requestAsync("update", params);
    this.#setUpdate("updating", { version, received: 0, size: params.size });
  }

  /** The keys to try, the pending key first. */
  get #keys(): string[] {
    return [this.#pendingDeviceKey, this.#deviceKey].filter(isKey);
  }

  start(): void {
    this.#connect();
  }

  /**
   * Sends a request and resolves with the device's result. While the first connection attempt is still in
   * progress the request waits for it, up to the request timeout.
   */
  async requestAsync<O extends Op>(op: O, params: OpParams<O>): Promise<OpResult<O>> {
    if (!this.#session && this.#status.state === "connecting" && !this.#disposed) {
      await this.#waitForConnectionAsync();
    }
    const session = this.#session;
    if (!session || this.#status.state !== "connected") {
      throw new ESP32RequestError("not_connected", this.#describeNotConnected());
    }
    return this.#sendRequestAsync(session, op, params);
  }

  async [Symbol.asyncDispose](): Promise<void> {
    this.#disposed = true;
    this.#clearTimers();
    clearTimeout(this.#updateStallTimer ?? undefined);
    this.#updateStallTimer = null;
    const attempt = this.#attempt;
    this.#attempt = null;
    this.#session = null;
    this.#failPending("disconnected", "the connection was closed by Sproot");
    if (attempt) {
      clearTimeout(attempt.timer ?? undefined);
      attempt.ws.close(1000, "Sproot closed the connection");
    }
    this.removeAllListeners();
  }

  #describeNotConnected(): string {
    const detail = this.#status.detail ? `: ${this.#status.detail}` : "";
    return `${this.hostName} is not connected (${this.#status.state}${detail})`;
  }

  #setStatus(state: ConnectionState, detail?: string, version?: string): void {
    const changed = state !== this.#status.state || detail !== this.#status.detail;
    this.#status = {
      state,
      since: changed ? new Date().toISOString() : this.#status.since,
      ...(detail !== undefined ? { detail } : {}),
      ...(version !== undefined ? { version } : {}),
    };
    if (changed) {
      const message = `ESP32 ${this.hostName} (subcontroller ${this.id}): ${state}${detail ? ` - ${detail}` : ""}`;
      if (state === "connected" || state === "connecting") {
        this.#logger.info(message);
      } else {
        this.#logger.warn(message);
      }
      this.emit("status", this.status);
    }
  }

  #connect(): void {
    this.#reconnectTimer = null;
    if (this.#disposed) {
      return;
    }
    const keys = this.#keys;
    if (keys.length === 0) {
      this.#setStatus("notAdopted", "Sproot has no key for this device; set it up over USB");
      return;
    }
    const address = this.#options.resolveAddress();
    if (!address) {
      this.#setStatus("unreachable", "the host name did not resolve over mDNS");
      this.#scheduleReconnect();
      return;
    }

    const key = keys[this.#keyIndex % keys.length]!;
    const url = `ws://${address}${DEVICE_WEBSOCKET_PATH}`;
    let ws: WebSocket;
    try {
      ws = this.#options.createWebSocket ? this.#options.createWebSocket(url) : new WebSocket(url);
    } catch (error) {
      this.#setStatus("unreachable", `could not open ${url}: ${(error as Error).message}`);
      this.#scheduleReconnect();
      return;
    }
    ws.binaryType = "arraybuffer";
    const attempt: Attempt = {
      ws,
      address,
      key,
      opened: false,
      handshake: null,
      session: null,
      keyRejected: false,
      timer: null,
    };
    this.#attempt = attempt;
    attempt.timer = setTimeout(
      () => this.#abort(attempt, "the WebSocket did not open in time"),
      this.#timing.connectTimeoutMs,
    );

    ws.addEventListener("open", () => this.#onOpen(attempt));
    ws.addEventListener("message", (event) => this.#onMessage(attempt, event));
    ws.addEventListener(
      "close",
      (event) => void this.#onCloseAsync(attempt, event.code, event.reason),
    );
    ws.addEventListener("error", () => {
      // A close event always follows, and handles the failure.
    });
  }

  #abort(attempt: Attempt, reason: string): void {
    if (attempt !== this.#attempt) {
      return;
    }
    this.#logger.debug(`ESP32 ${this.hostName}: closing the connection: ${reason}`);
    attempt.ws.close(CLOSE_BY_SPROOT, reason.slice(0, 120));
    void this.#onCloseAsync(attempt, CLOSE_BY_SPROOT, reason);
  }

  #onOpen(attempt: Attempt): void {
    if (attempt !== this.#attempt) {
      return;
    }
    attempt.opened = true;
    clearTimeout(attempt.timer ?? undefined);
    try {
      attempt.handshake = new HandshakeState({
        initiator: true,
        prologue: PROLOGUE,
        psk: Buffer.from(attempt.key, "hex"),
      });
      attempt.ws.send(attempt.handshake.writeMessage());
    } catch (error) {
      this.#abort(attempt, `the handshake could not start: ${(error as Error).message}`);
      return;
    }
    attempt.timer = setTimeout(
      () => this.#abort(attempt, "the device did not answer the handshake in time"),
      this.#timing.handshakeTimeoutMs,
    );
  }

  #onMessage(attempt: Attempt, event: MessageEvent): void {
    if (attempt !== this.#attempt) {
      return;
    }
    if (!(event.data instanceof ArrayBuffer)) {
      this.#abort(attempt, "the device sent a text frame");
      return;
    }
    const data = Buffer.from(event.data);
    if (!attempt.session) {
      void this.#completeHandshakeAsync(attempt, data);
      return;
    }

    let text: string;
    try {
      text = attempt.session.receive.decryptWithAd(Buffer.alloc(0), data).toString("utf8");
    } catch {
      this.#abort(attempt, "a message from the device failed to decrypt");
      return;
    }
    this.#logger.debug(`ESP32 ${this.hostName} <- ${text}`);
    this.#handleDeviceMessage(text);
  }

  async #completeHandshakeAsync(attempt: Attempt, data: Buffer): Promise<void> {
    clearTimeout(attempt.timer ?? undefined);
    let session: Session;
    try {
      attempt.handshake!.readMessage(data);
      const { send, receive } = attempt.handshake!.split();
      session = { ws: attempt.ws, send, receive };
    } catch {
      attempt.keyRejected = true;
      this.#abort(attempt, "the device's handshake reply failed to decrypt: wrong key");
      return;
    }
    attempt.handshake = null;
    attempt.session = session;
    this.#session = session;
    this.#reconnects = 0;

    if (attempt.key === this.#pendingDeviceKey) {
      const pendingKey = attempt.key;
      try {
        const promoted = await this.#options.promotePendingKeyAsync(pendingKey);
        if (promoted) {
          this.#deviceKey = pendingKey;
          this.#pendingDeviceKey = null;
          this.#keyIndex = 0;
          this.#logger.info(`ESP32 ${this.hostName}: the key from adoption is now the device key`);
        }
      } catch (error) {
        this.#logger.error(
          `ESP32 ${this.hostName}: failed to store the key from adoption: ${(error as Error).message}`,
        );
      }
      if (attempt !== this.#attempt) {
        return;
      }
    }

    let version: string;
    try {
      version = (await this.#sendRequestAsync(session, "hello", {})).version;
    } catch (error) {
      this.#abort(attempt, `hello failed: ${(error as Error).message}`);
      return;
    }
    if (attempt !== this.#attempt) {
      return;
    }
    this.#setStatus("connected", undefined, version);
    if (this.#update.state === "updating" && this.#update.version === version) {
      this.#setUpdate("succeeded", {
        version,
        message: `The device restarted on ${version}`,
      });
    }
    this.#startHeartbeat(attempt);
    this.emit("established");
  }

  #handleDeviceMessage(text: string): void {
    const parsed = parseDeviceMessage(text, (id) => this.#pending.get(id)?.op);
    if (!parsed.valid) {
      const pending = parsed.id == null ? undefined : this.#pending.get(parsed.id);
      if (pending && parsed.id != null) {
        this.#settle(parsed.id, new ESP32RequestError("invalid_reply", parsed.message));
      } else {
        this.#logger.warn(`ESP32 ${this.hostName}: ignored a message: ${parsed.message}`);
      }
      return;
    }
    const message = parsed.value;
    switch (message.kind) {
      case "event":
        this.#onUpdateEvent(message.event as DeviceEvent);
        this.emit("event", message.event as DeviceEvent);
        return;
      case "rejection":
        this.#logger.warn(
          `ESP32 ${this.hostName} rejected a message: ${message.error.code}: ${message.error.message}`,
        );
        return;
      case "reply": {
        const reply = message.reply;
        const id = reply.id!;
        if ("error" in reply) {
          this.#settle(id, new ESP32RequestError(reply.error.code, reply.error.message));
        } else {
          this.#settle(id, undefined, reply.result);
        }
        return;
      }
    }
  }

  #onUpdateEvent(event: DeviceEvent): void {
    const { version } = this.#update;
    const known = version !== undefined ? { version } : {};
    if (event.event === "updateProgress") {
      this.#setUpdate("updating", { ...known, received: event.received, size: event.size });
    } else if (event.event === "updateFinished") {
      this.#setUpdate(event.success ? "succeeded" : "failed", {
        ...known,
        message: event.message,
      });
    }
  }

  #setUpdate(
    state: FirmwareUpdateState,
    fields: Omit<FirmwareUpdateStatus, "state" | "since">,
  ): void {
    const since = state === this.#update.state ? this.#update.since : new Date().toISOString();
    this.#update = { state, ...fields, since };
    clearTimeout(this.#updateStallTimer ?? undefined);
    this.#updateStallTimer = null;
    if (state === "updating") {
      this.#updateStallTimer = setTimeout(() => {
        this.#updateStallTimer = null;
        const { version } = this.#update;
        this.#setUpdate("failed", {
          ...(version !== undefined ? { version } : {}),
          message: `The device sent no update progress for ${this.#timing.updateStallTimeoutMs / 1000} s`,
        });
      }, this.#timing.updateStallTimeoutMs);
    } else if (state === "failed") {
      this.#logger.warn(`ESP32 ${this.hostName}: firmware update failed: ${fields.message}`);
    } else if (state === "succeeded") {
      this.#logger.info(`ESP32 ${this.hostName}: firmware update succeeded: ${fields.message}`);
    }
    this.emit("update", this.updateStatus);
  }

  #settle(id: number, error: Error | undefined, result?: unknown): void {
    const pending = this.#pending.get(id);
    if (!pending) {
      return;
    }
    this.#pending.delete(id);
    clearTimeout(pending.timer);
    if (error) {
      pending.reject(error);
    } else {
      pending.resolve(result);
    }
  }

  #sendRequestAsync<O extends Op>(
    session: Session,
    op: O,
    params: OpParams<O>,
  ): Promise<OpResult<O>> {
    const id = this.#takeId();
    const text = JSON.stringify({ ...params, id, op });
    return new Promise<OpResult<O>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#settle(
          id,
          new ESP32RequestError(
            "timeout",
            `${op} to ${this.hostName} timed out after ${this.#timing.requestTimeoutMs} ms`,
          ),
        );
      }, this.#timing.requestTimeoutMs);
      this.#pending.set(id, { op, resolve: resolve as (result: unknown) => void, reject, timer });
      try {
        this.#logger.debug(`ESP32 ${this.hostName} -> ${text}`);
        session.ws.send(session.send.encryptWithAd(Buffer.alloc(0), Buffer.from(text, "utf8")));
      } catch (error) {
        this.#settle(
          id,
          new ESP32RequestError(
            "disconnected",
            `failed to send ${op}: ${(error as Error).message}`,
          ),
        );
      }
    });
  }

  #takeId(): number {
    for (;;) {
      const id = this.#nextId;
      this.#nextId = id >= MAX_MESSAGE_ID ? 1 : id + 1;
      if (!this.#pending.has(id)) {
        return id;
      }
    }
  }

  #waitForConnectionAsync(): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.off("status", onStatus);
        resolve();
      };
      const onStatus = (status: ConnectionStatus) => {
        if (status.state !== "connecting") {
          done();
        }
      };
      const timer = setTimeout(done, this.#timing.requestTimeoutMs);
      this.on("status", onStatus);
    });
  }

  #startHeartbeat(attempt: Attempt): void {
    clearInterval(this.#heartbeatTimer ?? undefined);
    this.#heartbeatTimer = setInterval(() => {
      const session = attempt.session;
      if (attempt !== this.#attempt || !session) {
        return;
      }
      this.#sendRequestAsync(session, "ping", {}).catch((error: Error) => {
        this.#abort(attempt, `heartbeat failed: ${error.message}`);
      });
    }, this.#timing.heartbeatIntervalMs);
  }

  async #onCloseAsync(attempt: Attempt, code: number, reason: string): Promise<void> {
    if (attempt !== this.#attempt) {
      return;
    }
    this.#attempt = null;
    clearTimeout(attempt.timer ?? undefined);
    clearInterval(this.#heartbeatTimer ?? undefined);
    this.#heartbeatTimer = null;
    const wasConnected = attempt.session != null && this.#status.state === "connected";
    this.#session = null;
    const closeText = reason ? `${reason} (${code})` : `code ${code}`;
    this.#failPending("disconnected", `the connection to ${this.hostName} closed: ${closeText}`);
    if (this.#disposed) {
      return;
    }

    if (attempt.session) {
      this.#setStatus("connecting", `reconnecting after the connection closed: ${closeText}`);
      if (wasConnected) {
        this.#reconnects = 0;
      }
    } else if (attempt.keyRejected || (attempt.opened && code === CLOSE_POLICY_VIOLATION)) {
      this.#keyIndex++;
      this.#setStatus("handshakeFailed", reason || "the device refused the handshake: wrong key");
    } else if (attempt.opened) {
      this.#setStatus(
        "unreachable",
        reason || `the connection closed during the handshake (${code})`,
      );
    } else {
      const oldFirmware = await this.#options
        .probeOldFirmwareAsync(attempt.address)
        .catch(() => false);
      if (this.#disposed || this.#attempt) {
        return;
      }
      if (oldFirmware) {
        this.#setStatus(
          "oldFirmware",
          "the device runs firmware from before the encrypted connection; reflash it over USB",
        );
      } else {
        this.#setStatus(
          "unreachable",
          `could not connect to ws://${attempt.address}${DEVICE_WEBSOCKET_PATH}`,
        );
      }
    }
    this.#scheduleReconnect();
  }

  #scheduleReconnect(): void {
    if (this.#disposed || this.#reconnectTimer) {
      return;
    }
    const base = Math.min(
      this.#timing.reconnectMaxMs,
      this.#timing.reconnectInitialMs * 2 ** Math.min(this.#reconnects, 16),
    );
    const delay = Math.round(base * (1 + Math.random() * 0.2));
    this.#reconnects++;
    this.#reconnectTimer = setTimeout(() => this.#connect(), delay);
  }

  #failPending(code: RequestFailure, message: string): void {
    for (const [id] of [...this.#pending]) {
      this.#settle(id, new ESP32RequestError(code, message));
    }
  }

  #clearTimers(): void {
    clearTimeout(this.#reconnectTimer ?? undefined);
    this.#reconnectTimer = null;
    clearInterval(this.#heartbeatTimer ?? undefined);
    this.#heartbeatTimer = null;
  }
}
