import { assert } from "chai";
import { context, SpanKind } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { Instrumentation } from "@opentelemetry/instrumentation";
import {
  InMemorySpanExporter,
  ReadableSpan,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import { Knex } from "knex";
import request from "supertest";
import { createInstrumentations } from "../telemetry/Telemetry";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { app, server } from "./setup";

describe("Database tracing", () => {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
  const contextManager = new AsyncLocalStorageContextManager();
  let instrumentations: Instrumentation[];
  let knex: Knex;
  let databaseName: string;

  before(() => {
    knex = app.get(DI_KEYS.KnexConnection);
    databaseName = (knex.client.config.connection as { database: string }).database;
    context.setGlobalContextManager(contextManager.enable());
    instrumentations = createInstrumentations();
    for (const instrumentation of instrumentations) {
      instrumentation.setTracerProvider(provider);
      instrumentation.enable();
    }
    // The app loaded these long before this spec runs. The require hook patches a module the next
    // time it is required, and both patches apply to prototypes the existing server and database
    // connections share.
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- import() loads through the ESM loader, which the require hook does not see.
    require("http");
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- As above.
    require("pg");
  });

  afterEach(() => {
    exporter.reset();
  });

  after(async () => {
    for (const instrumentation of instrumentations) {
      instrumentation.disable();
    }
    await provider.shutdown();
    context.disable();
  });

  /** Includes queries that the running server makes in the background, such as saving output states. */
  async function getQuerySpansAsync(): Promise<ReadableSpan[]> {
    await provider.forceFlush();
    return exporter
      .getFinishedSpans()
      .filter((span) => span.instrumentationScope.name === "@opentelemetry/instrumentation-pg");
  }

  it("records the queries of an API request as children of its request span", async () => {
    await request(server).get("/api/v2/journals").expect(200);

    const allQuerySpans = await getQuerySpansAsync();
    const serverSpan = exporter.getFinishedSpans().find((span) => span.kind === SpanKind.SERVER);
    assert.exists(serverSpan);
    const querySpans = allQuerySpans.filter(
      (span) => span.spanContext().traceId === serverSpan!.spanContext().traceId,
    );
    assert.isNotEmpty(querySpans);
    for (const span of querySpans) {
      assert.equal(span.kind, SpanKind.CLIENT);
      assert.equal(span.attributes["db.system.name"], "postgresql");
      assert.equal(span.attributes["db.namespace"], databaseName);
    }
  });

  it("records the query text with placeholders, but not the parameter values", async () => {
    const secret = "database-tracing-secret-value";
    const traceId = await provider.getTracer("test").startActiveSpan("parent", async (parent) => {
      await knex("sensors").where({ name: secret }).select("id");
      parent.end();
      return parent.spanContext().traceId;
    });

    const querySpans = (await getQuerySpansAsync()).filter(
      (span) => span.spanContext().traceId === traceId,
    );
    assert.lengthOf(querySpans, 1);
    const [span] = querySpans;
    assert.equal(span!.name, `pg.query:SELECT ${databaseName}`);
    assert.include(String(span!.attributes["db.query.text"]), "$1");
    for (const value of Object.values(span!.attributes)) {
      assert.notInclude(String(value), secret);
    }
  });

  it("does not record queries made outside of a traced request", async () => {
    const query = "select 1 as untraced";
    await knex.raw(query);

    const querySpans = await getQuerySpansAsync();
    assert.isEmpty(querySpans.filter((span) => span.attributes["db.query.text"] === query));
  });
});
