import TransportStream from "winston-transport";
import winston from "winston";
import { IEventBus, SprootEvent } from "../eventbus/IEventBus";
import { Events } from "../eventbus/events/Events";
import { LogEvent } from "../eventbus/events/logging/LogEvent";
import { EVENT_TYPE_ATTRIBUTE } from "../telemetry/Metrics";

const RESERVED_KEYS = new Set([
  "level",
  "message",
  "timestamp",
  "label",
  "splat",
  "stack",
  "levelLabel",
  "colorize",
  "context",
  "err",
]);

/** Structured fields meant for telemetry, which the live log view leaves out. */
const TELEMETRY_FIELD_PREFIX = "sproot.";

export class LiveLogTransport extends TransportStream {
  #eventBus: IEventBus;
  #logger: winston.Logger;

  constructor(eventBus: IEventBus, logger: winston.Logger) {
    super();
    this.#eventBus = eventBus;
    this.#logger = logger;
  }

  /**
   * Failures of log event handlers are not published, since publishing them would run the failing
   * handler again and log another failure.
   */
  override log(info: Record<string, unknown>, callback: () => void): void {
    if (info[EVENT_TYPE_ATTRIBUTE] === Events.LOG_EVENT) {
      callback();
      return;
    }
    try {
      const infoCopy = { ...info };

      const timestamp = infoCopy["timestamp"] as string | undefined;
      const level = infoCopy["level"] as string | undefined;
      const message = infoCopy["message"] as string | undefined;

      const metadata: Record<string, unknown> = {};

      for (const [key, value] of Object.entries(infoCopy)) {
        if (RESERVED_KEYS.has(key) || key.startsWith(TELEMETRY_FIELD_PREFIX)) {
          continue;
        }
        metadata[key] = value;
      }

      const payload = {
        timestamp: timestamp ?? new Date().toISOString(),
        level: level ?? "info",
        message: message ?? "",
        ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
      };

      const event = new LogEvent(payload);

      try {
        void this.#eventBus.publishAsync(event as SprootEvent<typeof Events.LOG_EVENT>);
      } catch (err) {
        this.#logger.error(`LiveLogTransport eventBus publish failed: ${err}`);
      }
    } catch (err) {
      this.#logger.error(`LiveLogTransport error: ${err}`);
    } finally {
      callback();
    }
  }

  isReady(): boolean {
    return true;
  }
}
