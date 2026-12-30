import { Readable } from "stream";
import winston from "winston";
import { FrameBuffer } from "./FrameBuffer";

export interface UpstreamConnectionOptions {
  logger: winston.Logger;
  url: string;
  headers: () => Record<string, string>;
  frameBuffer: FrameBuffer;
  fetchTimeoutMs?: number;
  initialReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  healthCheckIntervalMs?: number;
  /** Maximum allowed time without upstream data before reconnecting */
  staleStreamThresholdMs?: number;
}

export type UpstreamConnectionState =
  | { status: "disconnected"; reason?: string }
  | { status: "connecting"; attempt: number }
  | { status: "connected"; subscriberCount: number };

export class UpstreamConnection {
  #logger: winston.Logger;
  #url: string;
  #headers: () => Record<string, string>;
  #frameBuffer: FrameBuffer;
  #fetchTimeoutMs: number;
  #initialReconnectDelayMs: number;
  #maxReconnectDelayMs: number;
  #healthCheckIntervalMs: number;
  #staleStreamThresholdMs: number;

  #controller: AbortController | null = null;
  #readableStream: Readable | null = null;
  #reconnectTimeout: NodeJS.Timeout | null = null;
  #healthCheckTimeout: NodeJS.Timeout | null = null;
  #connecting: boolean = false;
  #connectionAbortListener: ((event: Event) => void) | null = null;
  #reconnectAttempt: number = 0;
  #lastDataReceivedAt: number = 0;
  #disconnectReason: string | undefined;
  #shouldReconnect: boolean = true;

  constructor(options: UpstreamConnectionOptions) {
    this.#logger = options.logger;
    this.#url = options.url;
    this.#headers = options.headers;
    this.#frameBuffer = options.frameBuffer;
    this.#fetchTimeoutMs = options.fetchTimeoutMs ?? 10000;
    this.#initialReconnectDelayMs = options.initialReconnectDelayMs ?? 1000;
    this.#maxReconnectDelayMs = options.maxReconnectDelayMs ?? 60000;
    this.#healthCheckIntervalMs = options.healthCheckIntervalMs ?? 2000;
    this.#staleStreamThresholdMs = options.staleStreamThresholdMs ?? 15000;
  }

  /**
   * Attempts since the last successful connection: 0 before the first, 1 for the first, and 2 or
   * more for retries.
   */
  getReconnectAttemptCount(): number {
    return this.#reconnectAttempt;
  }

  getState(): UpstreamConnectionState {
    if (this.#connecting) {
      return { status: "connecting", attempt: this.#reconnectAttempt };
    }
    if (!this.#readableStream) {
      return this.#disconnectReason === undefined
        ? { status: "disconnected" }
        : { status: "disconnected", reason: this.#disconnectReason };
    }
    return {
      status: "connected",
      subscriberCount: this.#frameBuffer.getSubscriberCount(),
    };
  }

  /**
   * Connects, replacing a connection that is already open. Returns false when it fails, which
   * schedules another attempt, or when an attempt is already in progress.
   */
  async connectAsync(): Promise<boolean> {
    if (this.#connecting) {
      this.#logger.debug("UpstreamConnection: connection attempt already in progress");
      return false;
    }
    this.#shouldReconnect = true;

    if (this.#readableStream) {
      this.#logger.debug("UpstreamConnection: already connected, disconnecting first");
      await this.#disconnectInternal();
    }

    this.#connecting = true;
    this.#reconnectAttempt++;
    let newController: AbortController | null = null;
    let timeoutId: NodeJS.Timeout | null = null;
    let upstream: Response | null = null;

    try {
      newController = new AbortController();
      timeoutId = setTimeout(() => newController?.abort(), this.#fetchTimeoutMs);

      this.#logger.info(
        `UpstreamConnection: connecting to ${this.#url} (attempt ${this.#reconnectAttempt})`,
      );

      upstream = await fetch(`${this.#url}/stream.mjpg`, {
        method: "GET",
        headers: this.#headers(),
        signal: newController.signal,
      });

      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }

      if (!upstream.ok || !upstream.body) {
        const errorMsg = `UpstreamConnection: invalid response (status: ${upstream.status})`;
        this.#logger.error("UpstreamConnection: invalid response", {
          "sproot.camera.upstream.status_code": upstream.status,
        });
        await upstream.body?.cancel();
        throw new Error(errorMsg);
      }

      this.#logger.info("UpstreamConnection: successfully connected to camera server");

      this.#controller = newController;
      this.#disconnectReason = undefined;
      try {
        this.#readableStream = Readable.fromWeb(upstream.body, {
          signal: this.#controller.signal,
        });
      } catch (e) {
        await upstream.body?.cancel();
        this.#controller.abort();
        this.#controller = null;
        this.#logger.error("UpstreamConnection: failed to create readable stream", { err: e });
        throw e;
      }

      this.#readableStream.pipe(this.#frameBuffer.getStream(), { end: false });
      this.#lastDataReceivedAt = Date.now();

      this.#connectionAbortListener = () => {
        this.#logger.info("UpstreamConnection: connection aborted");
        this.#readableStream?.unpipe(this.#frameBuffer.getStream());
        this.#readableStream?.destroy();
        this.#readableStream = null;
      };
      this.#controller.signal.addEventListener("abort", this.#connectionAbortListener);

      this.#scheduleHealthCheck();

      this.#readableStream
        .on("data", () => {
          this.#lastDataReceivedAt = Date.now();
        })
        .on("end", () => {
          this.#logger.info("UpstreamConnection: upstream stream ended");
          this.#handleDisconnect("stream ended");
        })
        .on("error", (e) => {
          const errorMsg = `UpstreamConnection: upstream error: ${e instanceof Error ? e.message : String(e)}`;
          this.#logger.error("UpstreamConnection: upstream error", { err: e });
          this.#handleDisconnect(errorMsg);
        });

      this.#reconnectAttempt = 0;
      return true;
    } catch (e) {
      this.#logger.error("UpstreamConnection: error connecting", { err: e });
      await upstream?.body?.cancel();
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      if (newController && !newController.signal.aborted) {
        newController.abort();
      }
      this.#handleDisconnect(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      this.#connecting = false;
    }
  }

  /**
   * Checks regularly that data is still arriving, and reconnects when none has for
   * `staleStreamThresholdMs`.
   */
  #scheduleHealthCheck(): void {
    if (this.#healthCheckTimeout) {
      clearTimeout(this.#healthCheckTimeout);
      this.#healthCheckTimeout = null;
    }

    const runCheck = () => {
      if (!this.#readableStream) {
        return;
      }

      const staleForMs = Date.now() - this.#lastDataReceivedAt;
      if (staleForMs >= this.#staleStreamThresholdMs) {
        this.#logger.warn("UpstreamConnection: no upstream data, reconnecting", {
          "sproot.camera.upstream.stale_ms": staleForMs,
        });
        this.#handleDisconnect(`stream stalled for ${staleForMs}ms`);
        return;
      }

      this.#healthCheckTimeout = setTimeout(runCheck, this.#healthCheckIntervalMs);
    };

    this.#healthCheckTimeout = setTimeout(runCheck, this.#healthCheckIntervalMs);
  }

  /**
   * Handles disconnection and schedules reconnection
   */
  #handleDisconnect(reason: string): void {
    void this.#disconnectAndReconnectAsync(reason);
  }

  async #disconnectAndReconnectAsync(reason: string): Promise<void> {
    this.#disconnectReason = reason;

    if (this.#reconnectTimeout) {
      clearTimeout(this.#reconnectTimeout);
      this.#reconnectTimeout = null;
    }

    await this.#disconnectInternal();

    const delay = this.#calculateReconnectDelay();
    this.#logger.info(`UpstreamConnection: disconnected - ${reason}, reconnect delay ${delay}ms`);
    if (!this.#shouldReconnect) {
      return;
    }

    this.#reconnectTimeout = setTimeout(() => {
      this.#reconnectTimeout = null;
      this.connectAsync().catch((e) => {
        this.#logger.error("UpstreamConnection: reconnection failed", { err: e });
      });
    }, delay);
  }

  /** Exponential backoff with 10% jitter, kept between the initial and maximum delays. */
  #calculateReconnectDelay(): number {
    const minDelay = this.#initialReconnectDelayMs;
    const maxDelay = this.#maxReconnectDelayMs;

    let delay = minDelay * Math.pow(2, this.#reconnectAttempt);
    delay = Math.min(delay, maxDelay);

    const jitter = delay * 0.1;
    delay += (Math.random() - 0.5) * 2 * jitter;

    return Math.max(minDelay, Math.min(delay, maxDelay));
  }

  /**
   * Internal disconnect without triggering reconnection
   */
  async #disconnectInternal(): Promise<void> {
    if (this.#healthCheckTimeout) {
      clearTimeout(this.#healthCheckTimeout);
      this.#healthCheckTimeout = null;
    }

    if (this.#reconnectTimeout) {
      clearTimeout(this.#reconnectTimeout);
      this.#reconnectTimeout = null;
    }

    if (this.#readableStream) {
      this.#readableStream.unpipe(this.#frameBuffer.getStream());
      this.#readableStream.removeAllListeners();
      this.#readableStream.destroy();
      this.#readableStream = null;
    }

    if (this.#controller) {
      if (this.#connectionAbortListener) {
        this.#controller.signal.removeEventListener("abort", this.#connectionAbortListener);
        this.#connectionAbortListener = null;
      }
      this.#controller.abort();
      this.#controller = null;
    }
  }

  /**
   * Disconnects immediately without attempting reconnection
   */
  disconnect(): void {
    this.#logger.info("UpstreamConnection: explicit disconnect");
    this.#shouldReconnect = false;
    this.#disconnectReason = "explicit disconnect";

    if (this.#reconnectTimeout) {
      clearTimeout(this.#reconnectTimeout);
      this.#reconnectTimeout = null;
    }

    void this.#disconnectInternal();
    this.#reconnectAttempt = 0;
  }
}
