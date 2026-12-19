import { assert } from "chai";
import { context, INVALID_SPAN_CONTEXT, trace, TraceFlags } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { Request, Response } from "express";
import * as sinon from "sinon";
import addDefaultProperties, {
  createDefaultProperties,
  getRequestId,
  REQUEST_ID_HEADER,
} from "../DefaultResponseProperties";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736";

describe("DefaultResponseProperties", () => {
  const contextManager = new AsyncLocalStorageContextManager();

  before(() => {
    context.setGlobalContextManager(contextManager.enable());
  });

  after(() => {
    context.disable();
  });

  function withActiveSpanContext<T>(traceId: string, spanId: string, fn: () => T): T {
    const span = trace.wrapSpanContext({ traceId, spanId, traceFlags: TraceFlags.SAMPLED });
    return context.with(trace.setSpan(context.active(), span), fn);
  }

  describe("getRequestId", () => {
    it("uses the active trace ID", () => {
      const requestId = withActiveSpanContext(TRACE_ID, "00f067aa0ba902b7", getRequestId);

      assert.equal(requestId, TRACE_ID);
    });

    it("falls back to a random UUID when no span is active", () => {
      const first = getRequestId();
      const second = getRequestId();

      assert.match(first, UUID);
      assert.match(second, UUID);
      assert.notEqual(first, second);
    });

    it("falls back to a random UUID when the active span context is invalid", () => {
      const requestId = withActiveSpanContext(
        INVALID_SPAN_CONTEXT.traceId,
        INVALID_SPAN_CONTEXT.spanId,
        getRequestId,
      );

      assert.match(requestId, UUID);
    });
  });

  describe("createDefaultProperties", () => {
    it("includes the timestamp and the request ID", () => {
      const properties = withActiveSpanContext(
        TRACE_ID,
        "00f067aa0ba902b7",
        createDefaultProperties,
      );

      assert.equal(properties.requestId, TRACE_ID);
      assert.isFalse(Number.isNaN(Date.parse(properties.timestamp)));
    });
  });

  describe("addDefaultProperties", () => {
    it("stores the default properties, sends the request ID header, and continues", () => {
      const setHeader = sinon.stub();
      const response = { locals: {}, setHeader } as unknown as Response;
      const next = sinon.stub();

      withActiveSpanContext(TRACE_ID, "00f067aa0ba902b7", () =>
        addDefaultProperties({} as Request, response, next),
      );

      assert.equal(response.locals["defaultProperties"].requestId, TRACE_ID);
      assert.isTrue(setHeader.calledOnceWith(REQUEST_ID_HEADER, TRACE_ID));
      assert.isTrue(next.calledOnce);
    });
  });
});
