import winston from "winston";
import type { ISettingsRepository } from "../database/settings/ISettingsRepository";
import { SETTINGS } from "../database/settings/SettingsSchema";
import { HeartbeatOutcome, recordHeartbeat } from "../telemetry/Metrics";

const PING_TIMEOUT_MS = 10_000;
/** Automations evaluate every second; two minutes without one means they have stopped. */
const MAX_EVALUATION_AGE_MS = 120_000;

/**
 * Pings `notifications.heartbeat_url` while automations are evaluating, so an outside watchdog
 * alerts when Sproot stops: from a power or network loss, a crash, or a stalled evaluation loop.
 * Failures are logged when the outcome changes, not on every run, and the URL is never logged.
 */
export class HeartbeatSender {
  readonly #settings: Pick<ISettingsRepository, "getAsync">;
  readonly #getLastEvaluatedAt: () => Date | null;
  readonly #logger: winston.Logger;
  readonly #timeoutMs: number;
  #lastOutcome: HeartbeatOutcome | "disabled" | null = null;

  constructor(
    settings: Pick<ISettingsRepository, "getAsync">,
    getLastEvaluatedAt: () => Date | null,
    logger: winston.Logger,
    timeoutMs = PING_TIMEOUT_MS,
  ) {
    this.#settings = settings;
    this.#getLastEvaluatedAt = getLastEvaluatedAt;
    this.#logger = logger;
    this.#timeoutMs = timeoutMs;
  }

  async runAsync(now = new Date()): Promise<HeartbeatOutcome | "disabled"> {
    const url = await this.#settings.getAsync(SETTINGS.notifications.heartbeat_url);
    if (url == null) {
      this.#lastOutcome = "disabled";
      return "disabled";
    }
    const lastEvaluatedAt = this.#getLastEvaluatedAt();
    const stalled =
      lastEvaluatedAt == null || now.getTime() - lastEvaluatedAt.getTime() > MAX_EVALUATION_AGE_MS;
    const failure = stalled ? null : await this.#pingAsync(url);
    const outcome: HeartbeatOutcome = stalled ? "stalled" : failure == null ? "sent" : "failed";
    recordHeartbeat(outcome);
    this.#logChange(outcome, failure);
    this.#lastOutcome = outcome;
    return outcome;
  }

  /** Returns why the ping failed, or null when the watchdog answered with a 2xx. */
  async #pingAsync(url: string): Promise<string | null> {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(this.#timeoutMs) });
      await response.body?.cancel();
      return response.ok ? null : `HTTP ${response.status}`;
    } catch (error) {
      return error instanceof Error && error.name === "TimeoutError"
        ? `no answer within ${this.#timeoutMs / 1000} seconds`
        : "the request could not be made";
    }
  }

  #logChange(outcome: HeartbeatOutcome, failure: string | null): void {
    if (outcome === this.#lastOutcome) {
      return;
    }
    if (outcome === "failed") {
      this.#logger.warn(`Heartbeat ping failed: ${failure}.`);
    } else if (outcome === "stalled") {
      this.#logger.warn("Heartbeat ping withheld: automations have not been evaluated recently.");
    } else if (this.#lastOutcome === "failed" || this.#lastOutcome === "stalled") {
      this.#logger.info("Heartbeat ping succeeded again.");
    }
  }
}
