import winston from "winston";
import { FrameBuffer } from "./FrameBuffer";
import { UpstreamConnection, UpstreamConnectionState } from "./UpstreamConnection";

export interface StreamProxyOptions {
  logger: winston.Logger;
  upstreamUrl: string;
  upstreamHeaders: () => Record<string, string>;
  upstreamInitialReconnectDelayMs?: number;
  upstreamMaxReconnectDelayMs?: number;
  upstreamFetchTimeoutMs?: number;
}

export interface StreamProxyStatus {
  upstream: UpstreamConnectionState;
  buffer: {
    subscriberCount: number;
  };
}

export class StreamProxy {
  #logger: winston.Logger;
  #frameBuffer: FrameBuffer;
  #upstreamConnection: UpstreamConnection;

  constructor(options: StreamProxyOptions) {
    this.#logger = options.logger;

    this.#frameBuffer = new FrameBuffer({
      logger: this.#logger,
    });

    this.#upstreamConnection = new UpstreamConnection({
      logger: this.#logger,
      url: options.upstreamUrl,
      headers: options.upstreamHeaders,
      frameBuffer: this.#frameBuffer,
      fetchTimeoutMs: options.upstreamFetchTimeoutMs ?? 10000,
      initialReconnectDelayMs: options.upstreamInitialReconnectDelayMs ?? 1000,
      maxReconnectDelayMs: options.upstreamMaxReconnectDelayMs ?? 60000,
    });
  }

  /** Returns whether the upstream connected. A failed attempt is retried in the background. */
  async startAsync(): Promise<boolean> {
    this.#logger.info("StreamProxy: starting");
    this.#logger.info(`StreamProxy: frame buffer created`);

    try {
      this.#logger.info("StreamProxy: connecting to upstream...");
      const connected = await this.#upstreamConnection.connectAsync();
      if (!connected) {
        const attempt = this.#upstreamConnection.getReconnectAttemptCount();
        if (attempt === 1) {
          this.#logger.info(
            "StreamProxy: initial connection failed, will retry connecting to upstream",
          );
        } else {
          this.#logger.info(`StreamProxy: reconnection attempt ${attempt} failed, will retry`);
        }
        return false;
      }

      this.#logger.info("StreamProxy: fully started");
      return true;
    } catch (e) {
      this.#logger.error("StreamProxy: error starting", { err: e });
      return false;
    }
  }

  async stopAsync(): Promise<void> {
    this.#logger.info("StreamProxy: stopping");

    try {
      this.#upstreamConnection.disconnect();

      this.#logger.info("StreamProxy: stopped");
    } catch (e) {
      this.#logger.error("StreamProxy: error stopping", { err: e });
    }
  }

  async reconnectAsync(): Promise<boolean> {
    this.#logger.info("StreamProxy: reconnecting to upstream");

    this.#upstreamConnection.disconnect();
    return this.#upstreamConnection.connectAsync();
  }

  getStatus(): StreamProxyStatus {
    return {
      upstream: this.#upstreamConnection.getState(),
      buffer: {
        subscriberCount: this.#frameBuffer.getSubscriberCount(),
      },
    };
  }

  /** Exposed for tests. */
  getFrameBuffer(): FrameBuffer {
    return this.#frameBuffer;
  }

  /** Exposed for tests. */
  getUpstreamConnection(): UpstreamConnection {
    return this.#upstreamConnection;
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.stopAsync();
  }
}

export default StreamProxy;
