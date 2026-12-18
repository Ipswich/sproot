import { context, ROOT_CONTEXT, Span, TimeInput, trace } from "@opentelemetry/api";
import { recordSpanFailure, SPROOT_SCOPE_NAME } from "./Streams";

export const SERVER_STARTUP_SPAN = "server.startup";

/** Span name of one step of the server's startup. */
export function startupStepSpanName(step: string): string {
  return `startup ${step}`;
}

/** The current time in milliseconds since the epoch, with the precision of `performance.now()`. */
export function currentTime(): number {
  return performance.timeOrigin + performance.now();
}

/**
 * Records the server's startup as a root span that begins when the process started, with a child
 * span for each step.
 *
 * Step spans are never made active, so the timers, sockets and listeners a step creates do not
 * carry the startup trace into the work they do later.
 */
export class StartupTrace {
  readonly #root: Span;
  readonly #rootContext;
  #ended = false;

  constructor(processStartTime: TimeInput = performance.timeOrigin) {
    this.#root = trace
      .getTracer(SPROOT_SCOPE_NAME)
      .startSpan(SERVER_STARTUP_SPAN, { startTime: processStartTime }, ROOT_CONTEXT);
    this.#rootContext = trace.setSpan(ROOT_CONTEXT, this.#root);
  }

  /** Records a step that has already finished. */
  recordStep(step: string, startTime: TimeInput, endTime: TimeInput = currentTime()): void {
    this.#startStepSpan(step, startTime).end(endTime);
  }

  /**
   * Runs `fn` as a step. When it throws, the step and the startup are marked failed, the startup
   * span ends, and the error is rethrown.
   */
  async stepAsync<T>(step: string, fn: () => T | Promise<T>): Promise<T> {
    const span = this.#startStepSpan(step, currentTime());
    let result: T;
    try {
      result = await context.with(ROOT_CONTEXT, fn);
    } catch (error) {
      const failedAt = currentTime();
      recordSpanFailure(span, error);
      span.end(failedAt);
      this.#endRoot(failedAt, error);
      throw error;
    }
    span.end(currentTime());
    return result;
  }

  /** Ends the startup span. Later calls do nothing. */
  end(): void {
    this.#endRoot(currentTime());
  }

  /** Ends the startup span as a failure. Later calls do nothing. */
  fail(error: unknown): void {
    this.#endRoot(currentTime(), error);
  }

  #endRoot(endTime: number, error?: unknown): void {
    if (this.#ended) {
      return;
    }
    this.#ended = true;
    if (error !== undefined) {
      recordSpanFailure(this.#root, error);
    }
    this.#root.end(endTime);
  }

  #startStepSpan(step: string, startTime: TimeInput): Span {
    return trace
      .getTracer(SPROOT_SCOPE_NAME)
      .startSpan(startupStepSpanName(step), { startTime }, this.#rootContext);
  }
}
