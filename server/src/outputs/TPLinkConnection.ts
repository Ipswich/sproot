import { Socket } from "net";
import { Plug } from "tplink-smarthome-api";
import { decrypt, encryptWithHeader } from "tplink-smarthome-crypto";
import { detachFromTrace } from "../telemetry/Spans";

const DEFAULT_PORT = 9999;
const HEADER_BYTES = 4;
/** Long enough to cover the gaps between the reads of one round. */
const IDLE_CLOSE_MS = 1000;
const PROBE_INTERVAL_MS = 5000;

type Command = {
  payload: string;
  timeoutMs: number;
  resolve: (response: string) => void;
  reject: (error: Error) => void;
};

/** The device could not be reached, or did not answer in time. */
export class NoAnswerError extends Error {}

/** The device closed the connection before it answered. */
class ConnectionClosedError extends NoAnswerError {}

/**
 * Sends commands to one TP-Link device, one at a time over one connection. Power changes go ahead of
 * other commands. The connection closes shortly after the last command.
 */
export class TPLinkConnection {
  #host: string;
  #port: number;
  #socket: Socket | null = null;
  #powerChanges: Command[] = [];
  #otherCommands: Command[] = [];
  #running: Promise<void> | null = null;
  #idleTimer: NodeJS.Timeout | undefined;
  #isClosing = false;
  #isSilent = false;
  #recoveredAt = 0;
  #lastProbeAt = 0;

  constructor(host: string, port: number = DEFAULT_PORT) {
    this.#host = host;
    this.#port = port;
  }

  /** True when the last command got no answer. */
  get isSilent(): boolean {
    return this.#isSilent;
  }

  /** The timeout starts when the command is sent, not while it waits for its turn. */
  sendAsync(payload: string, timeoutMs: number, isPowerChange: boolean): Promise<string> {
    return new Promise((resolve, reject) => {
      const commands = isPowerChange ? this.#powerChanges : this.#otherCommands;
      commands.push({ payload, timeoutMs, resolve, reject });
      this.#running ??= detachFromTrace(() => this.#runAsync());
    });
  }

  /**
   * Whether a power change that failed at `failedAt` may be sent again. Outputs that failed on the same
   * device share one try per interval, until the device answers again.
   */
  claimRetry(failedAt: number): boolean {
    if (!this.#isSilent && this.#recoveredAt >= failedAt) {
      return true;
    }
    const now = Date.now();
    if (now - Math.max(failedAt, this.#lastProbeAt) < PROBE_INTERVAL_MS) {
      return false;
    }
    this.#lastProbeAt = now;
    return true;
  }

  /** Resolves once the waiting commands are sent and the connection is closed. */
  async closeAsync(): Promise<void> {
    this.#isClosing = true;
    await this.#running;
    this.#disconnect();
  }

  async #runAsync(): Promise<void> {
    clearTimeout(this.#idleTimer);
    let command: Command | undefined;
    while ((command = this.#powerChanges.shift() ?? this.#otherCommands.shift())) {
      try {
        const response = await this.#exchangeAsync(command);
        if (this.#isSilent) {
          this.#recoveredAt = Date.now();
        }
        this.#isSilent = false;
        command.resolve(response);
      } catch (error) {
        this.#isSilent = true;
        command.reject(error as Error);
      }
    }
    this.#running = null;
    if (this.#isClosing) {
      this.#disconnect();
      return;
    }
    this.#idleTimer = setTimeout(() => this.#disconnect(), IDLE_CLOSE_MS);
  }

  /** A device may close an idle connection at any time, so a reused one gets a second try. */
  async #exchangeAsync(command: Command): Promise<string> {
    const isReused = this.#socket !== null;
    try {
      return await this.#sendOnceAsync(command);
    } catch (error) {
      if (isReused && error instanceof ConnectionClosedError) {
        return this.#sendOnceAsync(command);
      }
      throw error;
    }
  }

  #sendOnceAsync({ payload, timeoutMs }: Command): Promise<string> {
    const isNew = this.#socket === null;
    const socket = (this.#socket ??= this.#createSocket());

    return new Promise((resolve, reject) => {
      let received = Buffer.alloc(0);

      const finish = () => {
        clearTimeout(timer);
        socket.off("data", onData);
        socket.off("close", onClose);
        socket.off("error", onError);
      };
      const fail = (error: NoAnswerError) => {
        finish();
        socket.destroy();
        this.#disconnect();
        reject(error);
      };
      const onData = (data: Buffer) => {
        received = Buffer.concat([received, data]);
        if (received.length < HEADER_BYTES) {
          return;
        }
        const end = HEADER_BYTES + received.readUInt32BE(0);
        if (received.length >= end) {
          finish();
          resolve(decrypt(received.subarray(HEADER_BYTES, end)).toString("utf8"));
        }
      };
      const onClose = () =>
        fail(new ConnectionClosedError(`${this.#host} closed the connection without an answer`));
      const onError = (cause: Error) =>
        fail(new ConnectionClosedError(`Connection to ${this.#host} failed`, { cause }));
      const timer = setTimeout(
        () => fail(new NoAnswerError(`${this.#host} did not answer within ${timeoutMs} ms`)),
        timeoutMs,
      );

      socket.on("data", onData);
      socket.on("close", onClose);
      socket.on("error", onError);
      if (isNew) {
        socket.connect({ host: this.#host, port: this.#port });
      }
      socket.write(encryptWithHeader(payload));
    });
  }

  #createSocket(): Socket {
    const socket = new Socket();
    socket.setNoDelay(true);
    const forget = () => {
      if (this.#socket === socket) {
        this.#socket = null;
      }
    };
    socket.on("error", forget);
    socket.on("end", forget);
    socket.on("close", forget);
    return socket;
  }

  #disconnect(): void {
    clearTimeout(this.#idleTimer);
    this.#socket?.destroy();
    this.#socket = null;
  }
}

/** The connections to the TP-Link devices, one for each address. */
export class TPLinkConnections {
  #defaultTimeoutMs: number;
  #connections = new Map<string, TPLinkConnection>();

  constructor(defaultTimeoutMs: number) {
    this.#defaultTimeoutMs = defaultTimeoutMs;
  }

  get(host: string): TPLinkConnection {
    let connection = this.#connections.get(host);
    if (!connection) {
      connection = new TPLinkConnection(host);
      this.#connections.set(host, connection);
    }
    return connection;
  }

  /** Makes a plug share its device's connection, where the library would open one for every command. */
  route(plug: Plug): void {
    plug.send = (payload, sendOptions) =>
      this.get(plug.host).sendAsync(
        typeof payload === "string" ? payload : JSON.stringify(payload),
        sendOptions?.timeout ?? this.#defaultTimeoutMs,
        isPowerChange(payload),
      );
  }

  /** Resolves once every waiting command is sent and every connection is closed. */
  async closeAsync(): Promise<void> {
    await Promise.all([...this.#connections.values()].map((connection) => connection.closeAsync()));
  }
}

function isPowerChange(payload: string | Record<string, unknown>): boolean {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  return text.includes('"set_relay_state"');
}
