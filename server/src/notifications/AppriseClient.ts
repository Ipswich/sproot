import { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";

const SEND_TIMEOUT_MS = 30_000;
const STATUS_TIMEOUT_MS = 5_000;

export type AppriseMessage = {
  url: string;
  title: string;
  body: string;
  type: NotificationSeverity;
};

export type AppriseSendResult = { ok: true } | { ok: false; reason: string; statusCode?: number };

/**
 * Sends notifications through the stateless `/notify/` endpoint of an Apprise API server, one
 * destination URL per request. Failure reasons never include the destination URL.
 */
export class AppriseClient {
  readonly #baseUrl: string;
  readonly #sendTimeoutMs: number;

  constructor(baseUrl: string, sendTimeoutMs = SEND_TIMEOUT_MS) {
    this.#baseUrl = baseUrl.replace(/\/+$/, "");
    this.#sendTimeoutMs = sendTimeoutMs;
  }

  /** Creates a client for `APPRISE_URL`, or returns null when it is not set. */
  static fromEnvironment(env: NodeJS.ProcessEnv = process.env): AppriseClient | null {
    const baseUrl = env["APPRISE_URL"]?.trim();
    return baseUrl ? new AppriseClient(baseUrl) : null;
  }

  async sendAsync(message: AppriseMessage): Promise<AppriseSendResult> {
    let response: Response;
    try {
      response = await fetch(`${this.#baseUrl}/notify/`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          urls: message.url,
          title: message.title,
          body: message.body,
          type: message.type,
          format: "text",
        }),
        signal: AbortSignal.timeout(this.#sendTimeoutMs),
      });
    } catch (error) {
      return { ok: false, reason: describeRequestFailure(error, this.#sendTimeoutMs) };
    }
    await response.body?.cancel();

    if (response.ok) {
      return { ok: true };
    }
    return {
      ok: false,
      statusCode: response.status,
      reason: describeErrorStatus(response.status),
    };
  }

  /** Whether the server answers its `/status` health check with 200. */
  async isReachableAsync(): Promise<boolean> {
    try {
      const response = await fetch(`${this.#baseUrl}/status`, {
        signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
      });
      await response.body?.cancel();
      return response.status === 200;
    } catch {
      return false;
    }
  }
}

function describeErrorStatus(status: number): string {
  switch (status) {
    case 400:
      return "Apprise rejected the destination URL (HTTP 400).";
    case 424:
      return "Apprise could not deliver the notification (HTTP 424).";
    case 429:
      return "Apprise is rate limiting requests (HTTP 429).";
    default:
      return `Apprise responded with HTTP ${status}.`;
  }
}

function describeRequestFailure(error: unknown, timeoutMs: number): string {
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return `Apprise did not respond within ${timeoutMs / 1000} seconds.`;
  }
  const code = (error as { cause?: { code?: unknown } })?.cause?.code;
  return typeof code === "string"
    ? `Could not reach Apprise (${code}).`
    : "Could not reach Apprise.";
}
