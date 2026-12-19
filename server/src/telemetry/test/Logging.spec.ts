import { assert } from "chai";
import { context, logs, SeverityNumber, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { Instrumentation } from "@opentelemetry/instrumentation";
import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  SimpleLogRecordProcessor,
} from "@opentelemetry/sdk-logs";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import TransportStream from "winston-transport";
import type * as Winston from "winston";
import { createInstrumentations } from "../Telemetry";

class RecordingTransport extends TransportStream {
  readonly records: Record<string, unknown>[] = [];

  override log(info: Record<string, unknown>, callback: () => void): void {
    this.records.push({ ...info });
    callback();
  }
}

describe("Telemetry logging", () => {
  const logExporter = new InMemoryLogRecordExporter();
  const loggerProvider = new LoggerProvider({
    processors: [new SimpleLogRecordProcessor({ exporter: logExporter })],
  });
  const tracerProvider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter: new InMemorySpanExporter() })],
  });
  const contextManager = new AsyncLocalStorageContextManager();
  let instrumentations: Instrumentation[];
  let winston: typeof Winston;

  before(() => {
    context.setGlobalContextManager(contextManager.enable());
    trace.setGlobalTracerProvider(tracerProvider);
    logs.setGlobalLoggerProvider(loggerProvider);
    instrumentations = createInstrumentations();
    for (const instrumentation of instrumentations) {
      instrumentation.enable();
    }

    // The require hook patches winston's Logger when its file is next required, and other specs
    // may have loaded winston already.
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- import() loads through the ESM loader, which the require hook does not see.
    require("winston/lib/winston/logger.js");
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- As above.
    winston = require("winston") as typeof Winston;
  });

  afterEach(() => {
    logExporter.reset();
  });

  after(async () => {
    for (const instrumentation of instrumentations) {
      instrumentation.disable();
    }
    logs.disable();
    trace.disable();
    await loggerProvider.shutdown();
    await tracerProvider.shutdown();
    context.disable();
  });

  function createLogger(transport: RecordingTransport): Winston.Logger {
    return winston.createLogger({ level: "info", transports: [transport] });
  }

  it("sends each winston log to the logs SDK with its severity and message", () => {
    const logger = createLogger(new RecordingTransport());

    logger.warn("Sensor 3 did not respond", { sensorId: 3 });

    const records = logExporter.getFinishedLogRecords();
    assert.lengthOf(records, 1);
    assert.equal(records[0]!.body, "Sensor 3 did not respond");
    assert.equal(records[0]!.severityNumber, SeverityNumber.WARN);
    assert.equal(records[0]!.severityText, "warn");
    assert.equal(records[0]!.attributes["sensorId"], 3);
  });

  it("sends structured fields as attributes and an err field as the exception", () => {
    const logger = createLogger(new RecordingTransport());
    const error = new TypeError("fetch failed");

    logger.error("Failed to read ESP32_BME280 sensor 7. TypeError: fetch failed", {
      "sproot.sensor.id": 7,
      "sproot.subcontroller.id": 2,
      err: error,
    });

    const attributes = logExporter.getFinishedLogRecords()[0]!.attributes;
    assert.equal(attributes["sproot.sensor.id"], 7);
    assert.equal(attributes["sproot.subcontroller.id"], 2);
    assert.equal(attributes["exception.type"], "TypeError");
    assert.equal(attributes["exception.message"], "fetch failed");
    assert.equal(attributes["exception.stacktrace"], error.stack);
    assert.notProperty(attributes, "err");
  });

  it("links a log written inside a span to that span's trace", () => {
    const logger = createLogger(new RecordingTransport());

    const spanContext = tracerProvider.getTracer("test").startActiveSpan("request", (span) => {
      logger.info("Handling the request");
      span.end();
      return span.spanContext();
    });

    const records = logExporter.getFinishedLogRecords();
    assert.lengthOf(records, 1);
    assert.equal(records[0]!.spanContext?.traceId, spanContext.traceId);
    assert.equal(records[0]!.spanContext?.spanId, spanContext.spanId);
  });

  it("leaves a log written outside a span without a trace", () => {
    const logger = createLogger(new RecordingTransport());

    logger.info("Background work");

    const records = logExporter.getFinishedLogRecords();
    assert.lengthOf(records, 1);
    assert.isUndefined(records[0]!.spanContext);
  });

  it("does not add trace fields to what the logger's own transports receive", () => {
    const transport = new RecordingTransport();
    const logger = createLogger(transport);

    tracerProvider.getTracer("test").startActiveSpan("request", (span) => {
      logger.info("Handling the request");
      span.end();
    });

    assert.lengthOf(transport.records, 1);
    assert.notProperty(transport.records[0], "trace_id");
    assert.notProperty(transport.records[0], "span_id");
  });

  it("sends only logs at or above the logger's level", () => {
    const logger = createLogger(new RecordingTransport());

    logger.debug("Polling sensors");

    assert.isEmpty(logExporter.getFinishedLogRecords());
  });
});
