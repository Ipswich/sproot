import winston from "winston";
import { IEventBus, SprootEvent, Unsubscribe } from "./IEventBus";
import { EventMap } from "./events/EventMap";
import { Events } from "./events/Events";
import {
  EVENT_TYPE_ATTRIBUTE,
  Outcome,
  recordEventHandled,
  recordEventPublished,
  startDurationTimer,
} from "../telemetry/Metrics";
import { eventHandlerSpanName, withChildSpanAsync } from "../telemetry/Spans";

type Handler = (event: SprootEvent) => unknown;

export class MemoryEventBus implements IEventBus {
  #logger: winston.Logger;
  #handlers = new Map<keyof EventMap, Set<Handler>>();

  constructor(logger: winston.Logger) {
    this.#logger = logger;
  }

  async publishAsync(event: SprootEvent): Promise<void> {
    recordEventPublished(event.type);
    const handlers = this.#handlers.get(event.type);

    if (!handlers) {
      return;
    }

    await Promise.all([...handlers].map((handler) => this.#handleAsync(handler, event)));
  }

  subscribe<T extends keyof EventMap>(
    type: T,
    handler: (event: SprootEvent<T>) => void | Promise<void>,
  ): Unsubscribe {
    if (!this.#handlers.has(type)) {
      this.#handlers.set(type, new Set());
    }

    const handlers = this.#handlers.get(type)!;

    handlers.add(handler as Handler);

    return () => {
      handlers.delete(handler as Handler);
    };
  }

  async #handleAsync(handler: Handler, event: SprootEvent): Promise<void> {
    const elapsedSeconds = startDurationTimer();
    let outcome: Outcome = "success";
    try {
      await this.#runHandlerAsync(handler, event);
    } catch (err) {
      outcome = "failure";
      const detail = err instanceof Error ? err.message : String(err);
      this.#logger.error(`Error handling event ${event.type}: ${detail}`, {
        [EVENT_TYPE_ATTRIBUTE]: event.type,
        err,
      });
    } finally {
      recordEventHandled(event.type, elapsedSeconds(), outcome);
    }
  }

  /**
   * Log events are published for every log line, so their handlers run without a span of their
   * own; a span per log line would fill the traces of whatever logged it.
   */
  async #runHandlerAsync(handler: Handler, event: SprootEvent): Promise<void> {
    if (event.type === Events.LOG_EVENT) {
      await handler(event);
      return;
    }
    await withChildSpanAsync(
      eventHandlerSpanName(event.type),
      { attributes: { [EVENT_TYPE_ATTRIBUTE]: event.type } },
      async () => {
        await handler(event);
      },
    );
  }
}
