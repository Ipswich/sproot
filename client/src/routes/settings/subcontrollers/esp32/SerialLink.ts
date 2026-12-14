import {
  PROTOCOL_VERSION,
  ProtocolError,
  SerialCommandDefinitions,
  SerialCommandName,
} from "@sproot/common/esp32/Protocol";
import {
  formatSerialLine,
  isSerialProtocolLine,
  parseSerialReply,
} from "@sproot/common/esp32/ProtocolValidation";

/** The parts of the Web Serial `SerialPort` that Sproot uses. */
export interface WebSerialPort {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  setSignals(signals: {
    dataTerminalReady?: boolean;
    requestToSend?: boolean;
  }): Promise<void>;
}

interface WebSerial {
  requestPort(): Promise<WebSerialPort>;
}

/** Returns the browser's Web Serial API, or null in a browser without it or outside a secure context. */
export function getWebSerial(): WebSerial | null {
  const serial = (navigator as Navigator & { serial?: WebSerial }).serial;
  return serial && typeof serial.requestPort === "function" ? serial : null;
}

export const SERIAL_BAUD_RATE = 115200;

export type SerialOutcome<C extends SerialCommandName> =
  | { kind: "result"; result: SerialCommandDefinitions[C]["result"] }
  | { kind: "error"; error: ProtocolError | { code: string; message: string } }
  | { kind: "timeout" };

interface Waiter {
  command: SerialCommandName;
  settle: (line: string | null) => void;
}

/** Sends serial commands to the device and reads its replies, passing every other line to `onLog`. */
export class SerialLink {
  readonly #port: WebSerialPort;
  readonly #onLog: (line: string) => void;
  readonly #waiters = new Map<number, Waiter>();
  #reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  #readLoop: Promise<void> | null = null;
  #nextId = 1;
  #closed = false;
  #sawOutput = false;

  private constructor(port: WebSerialPort, onLog: (line: string) => void) {
    this.#port = port;
    this.#onLog = onLog;
  }

  /** Opens the port at the firmware's baud rate without pulsing the reset lines. */
  static async openAsync(
    port: WebSerialPort,
    onLog: (line: string) => void,
  ): Promise<SerialLink> {
    await port.open({ baudRate: SERIAL_BAUD_RATE });
    await port.setSignals({ dataTerminalReady: false, requestToSend: false });
    const link = new SerialLink(port, onLog);
    link.#readLoop = link.#readAsync();
    return link;
  }

  /** True once the device has printed any line that is not a protocol reply. */
  get sawOutput(): boolean {
    return this.#sawOutput;
  }

  async sendAsync<C extends SerialCommandName>(
    command: C,
    params: SerialCommandDefinitions[C]["params"],
    timeoutMs: number,
  ): Promise<SerialOutcome<C>> {
    const writable = this.#port.writable;
    if (this.#closed || !writable) {
      return {
        kind: "error",
        error: { code: "closed", message: "the serial port is closed" },
      };
    }
    const id = this.#nextId++;
    const line = formatSerialLine({
      v: PROTOCOL_VERSION,
      id,
      op: command,
      ...params,
    } as Parameters<typeof formatSerialLine>[0]);

    const replyLine = new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => {
        this.#waiters.delete(id);
        resolve(null);
      }, timeoutMs);
      this.#waiters.set(id, {
        command,
        settle: (reply) => {
          clearTimeout(timer);
          this.#waiters.delete(id);
          resolve(reply);
        },
      });
    });

    const writer = writable.getWriter();
    try {
      await writer.write(new TextEncoder().encode(`${line}\n`));
    } finally {
      writer.releaseLock();
    }

    const reply = await replyLine;
    if (reply === null) {
      return { kind: "timeout" };
    }
    const parsed = parseSerialReply(command, reply);
    if (!parsed.valid) {
      return {
        kind: "error",
        error: { code: parsed.reason, message: parsed.message },
      };
    }
    if ("error" in parsed.value) {
      return { kind: "error", error: parsed.value.error };
    }
    return {
      kind: "result",
      result: parsed.value.result as SerialCommandDefinitions[C]["result"],
    };
  }

  async closeAsync(): Promise<void> {
    if (this.#closed) {
      return;
    }
    this.#closed = true;
    for (const waiter of this.#waiters.values()) {
      waiter.settle(null);
    }
    try {
      await this.#reader?.cancel();
    } catch {
      // The stream is already errored or closed.
    }
    await this.#readLoop;
    try {
      await this.#port.close();
    } catch {
      // The port is already closed, or the device was unplugged.
    }
  }

  async #readAsync(): Promise<void> {
    const readable = this.#port.readable;
    if (!readable) {
      return;
    }
    this.#reader = readable.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { value, done } = await this.#reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        let end: number;
        while ((end = buffer.indexOf("\n")) >= 0) {
          this.#handleLine(buffer.slice(0, end).replace(/\r$/, ""));
          buffer = buffer.slice(end + 1);
        }
      }
    } catch (error) {
      if (!this.#closed) {
        this.#onLog(`Serial read failed: ${(error as Error).message}`);
      }
    } finally {
      this.#reader.releaseLock();
      this.#reader = null;
    }
  }

  #handleLine(line: string): void {
    if (!isSerialProtocolLine(line)) {
      if (line.trim().length > 0) {
        this.#sawOutput = true;
        this.#onLog(line);
      }
      return;
    }
    this.#onLog(redactSerialLine(line));
    const waiter = this.#waiterFor(line);
    waiter?.settle(line);
  }

  /** A reply with a null id answers a command the device could not read; it goes to the only command waiting. */
  #waiterFor(line: string): Waiter | undefined {
    let id: unknown;
    try {
      id = (JSON.parse(line.slice(line.indexOf(" ") + 1)) as { id?: unknown })
        .id;
    } catch {
      return undefined;
    }
    if (typeof id === "number") {
      return this.#waiters.get(id);
    }
    if (id === null && this.#waiters.size === 1) {
      return this.#waiters.values().next().value;
    }
    return undefined;
  }
}

const SECRET_FIELDS = ["pass", "key", "apPassword"];

/** Hides the Wi-Fi password, device key and hotspot password in a protocol line shown in the log. */
export function redactSerialLine(line: string): string {
  try {
    const prefixEnd = line.indexOf(" ") + 1;
    const message = JSON.parse(line.slice(prefixEnd)) as Record<
      string,
      unknown
    >;
    for (const field of SECRET_FIELDS) {
      if (field in message) {
        message[field] = "***";
      }
    }
    return `${line.slice(0, prefixEnd)}${JSON.stringify(message)}`;
  } catch {
    return line;
  }
}
