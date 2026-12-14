import { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";

import { DEVICE_WEBSOCKET_PATH, NOISE_PROLOGUE } from "@sproot/common/esp32/Protocol";
import { CipherState, HandshakeState } from "../Noise";

export interface DeviceRequest {
  id: number;
  op: string;
  [param: string]: unknown;
}

/** What the fake device does with a request: send a reply (any JSON text), stay silent, or close the socket. */
export type RequestBehaviour = { reply: string } | { silent: true } | { close: true };

const EMPTY = Buffer.alloc(0);

/**
 * A device side of the encrypted connection for tests: a WebSocket server on 127.0.0.1 that answers the Noise
 * handshake with its key, closing with 1008 on a wrong key as the firmware does, then answers requests through
 * `handle`, which replies to `hello` and `ping` by default.
 */
export class FakeDevice {
  key: Buffer | null;
  version = "1.0.0";
  /** When set, the device accepts the WebSocket and never answers the handshake. */
  ignoreHandshake = false;
  handle: (request: DeviceRequest) => RequestBehaviour = (request) => this.defaultReply(request);
  readonly requests: DeviceRequest[] = [];
  handshakes = 0;
  connections = 0;
  #server: WebSocketServer;
  #socket: WebSocket | null = null;
  #send: CipherState | null = null;

  private constructor(server: WebSocketServer, key: Buffer | null) {
    this.#server = server;
    this.key = key;
    server.on("connection", (socket) => this.#onConnection(socket));
  }

  static async startAsync(keyHex: string | null): Promise<FakeDevice> {
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0, path: DEVICE_WEBSOCKET_PATH });
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    return new FakeDevice(server, keyHex ? Buffer.from(keyHex, "hex") : null);
  }

  get address(): string {
    return `127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  get connected(): boolean {
    return this.#socket != null && this.#send != null;
  }

  defaultReply(request: DeviceRequest): RequestBehaviour {
    switch (request.op) {
      case "hello":
        return {
          reply: JSON.stringify({
            id: request.id,
            result: { version: this.version, protocol: 1, hostName: "sproot-fake" },
          }),
        };
      case "ping":
        return { reply: JSON.stringify({ id: request.id, result: {} }) };
      default:
        return {
          reply: JSON.stringify({
            id: request.id,
            error: { code: "unknown_op", message: `unknown op ${request.op}` },
          }),
        };
    }
  }

  /** Sends an encrypted message, such as an event, on the current session. */
  sendText(text: string): void {
    this.#socket!.send(this.#send!.encryptWithAd(EMPTY, Buffer.from(text, "utf8")));
  }

  /** Closes the current session from the device side. */
  drop(code = 1001, reason = "session timed out"): void {
    this.#socket?.close(code, reason);
  }

  async closeAsync(): Promise<void> {
    for (const client of this.#server.clients) {
      client.terminate();
    }
    await new Promise<void>((resolve) => this.#server.close(() => resolve()));
  }

  #onConnection(socket: WebSocket): void {
    this.connections++;
    let handshake: HandshakeState | null = null;
    let receive: CipherState | null = null;
    let send: CipherState | null = null;

    socket.on("message", (data, isBinary) => {
      if (!isBinary) {
        socket.close(1003, "unsupported frame");
        return;
      }
      const message = Buffer.from(data as Buffer);
      if (!receive || !send) {
        if (this.ignoreHandshake) {
          return;
        }
        if (!this.key) {
          socket.close(1008, "device has no key");
          return;
        }
        try {
          handshake = new HandshakeState({
            initiator: false,
            prologue: Buffer.from(NOISE_PROLOGUE, "utf8"),
            psk: this.key,
          });
          handshake.readMessage(message);
          socket.send(handshake.writeMessage());
          ({ send, receive } = handshake.split());
        } catch {
          socket.close(1008, "handshake failed");
          return;
        }
        if (this.#socket && this.#socket !== socket) {
          this.#socket.close(1000, "replaced by a newer session");
        }
        this.#socket = socket;
        this.#send = send;
        this.handshakes++;
        return;
      }

      let request: DeviceRequest;
      try {
        request = JSON.parse(receive.decryptWithAd(EMPTY, message).toString("utf8"));
      } catch {
        socket.close(1008, "decrypt failed");
        return;
      }
      this.requests.push(request);
      const behaviour = this.handle(request);
      if ("reply" in behaviour) {
        socket.send(send.encryptWithAd(EMPTY, Buffer.from(behaviour.reply, "utf8")));
      } else if ("close" in behaviour) {
        socket.close(1011, "internal error");
      }
    });
    socket.on("close", () => {
      if (this.#socket === socket) {
        this.#socket = null;
        this.#send = null;
      }
    });
  }
}
