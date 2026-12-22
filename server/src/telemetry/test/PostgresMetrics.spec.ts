import { assert } from "chai";
import * as sinon from "sinon";
import * as PostgresMetrics from "../PostgresMetrics";
import { observePostgres, PostgresSource } from "../PostgresMetrics";
import { InMemoryTelemetry } from "./InMemoryTelemetry";

type StubbedSource = Record<keyof PostgresSource, sinon.SinonStub>;

function createSource(overrides: Partial<StubbedSource> = {}): StubbedSource {
  return {
    getPostgresActivityAsync: sinon.stub().resolves({
      startedAt: new Date(1_700_000_000_000),
      connectionLimit: 100,
      connections: { active: 1, idle: 4, idleInTransaction: 2 },
      waitingForLock: 3,
      longestTransactionSeconds: 12.5,
      commits: 900,
      rollbacks: 5,
      rowsInserted: 60,
      rowsUpdated: 20,
      rowsDeleted: 10,
      blocksFromCache: 990,
      blocksFromDisk: 10,
      temporaryFileBytes: 4096,
      deadlocks: 6,
    }),
    getPostgresIoAsync: sinon.stub().resolves([
      { object: "relation", readBytes: 100, writtenBytes: 200 },
      { object: "wal", readBytes: 0, writtenBytes: 300 },
    ]),
    getPostgresMemoryAsync: sinon
      .stub()
      .resolves({ privateBytes: 10, sharedBytes: 20, fileBytes: 30 }),
    getPostgresCpuAsync: sinon.stub().resolves({ userSeconds: 7, systemSeconds: 2 }),
    getTableSizesAsync: sinon.stub().resolves([
      { table: "sensor_data", sizeBytes: 5000 },
      { table: "other", sizeBytes: 700 },
    ]),
    ...overrides,
  };
}

describe("observePostgres", () => {
  let telemetry: InMemoryTelemetry;
  let stopObserving: () => void;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
    stopObserving = () => {};
  });

  afterEach(async () => {
    stopObserving();
    await telemetry.unregisterAsync();
  });

  /** Maps each series' attribute values, joined with a space, to its value. */
  async function getValuesAsync(metric: string): Promise<Record<string, unknown>> {
    const points = await telemetry.getDataPointsAsync(metric);
    return Object.fromEntries(
      points.map((point) => [Object.values(point.attributes).join(" "), point.value]),
    );
  }

  it("reports everything Postgres says about itself", async () => {
    stopObserving = observePostgres(createSource());

    const expected: Record<string, Record<string, number>> = {
      [PostgresMetrics.POSTGRES_UP_METRIC]: { "": 1 },
      [PostgresMetrics.POSTGRES_START_TIME_METRIC]: { "": 1_700_000_000 },
      [PostgresMetrics.POSTGRES_CONNECTIONS_METRIC]: { active: 1, idle: 4, idle_in_transaction: 2 },
      [PostgresMetrics.POSTGRES_CONNECTION_LIMIT_METRIC]: { "": 100 },
      [PostgresMetrics.POSTGRES_LOCK_WAITS_METRIC]: { "": 3 },
      [PostgresMetrics.POSTGRES_LONGEST_TRANSACTION_METRIC]: { "": 12.5 },
      [PostgresMetrics.POSTGRES_TRANSACTIONS_METRIC]: { commit: 900, rollback: 5 },
      [PostgresMetrics.POSTGRES_ROWS_METRIC]: { insert: 60, update: 20, delete: 10 },
      [PostgresMetrics.POSTGRES_BLOCK_READS_METRIC]: { cache: 990, disk: 10 },
      [PostgresMetrics.POSTGRES_TEMPORARY_FILE_SIZE_METRIC]: { "": 4096 },
      [PostgresMetrics.POSTGRES_DEADLOCKS_METRIC]: { "": 6 },
      [PostgresMetrics.POSTGRES_IO_METRIC]: {
        "relation read": 100,
        "relation write": 200,
        "wal read": 0,
        "wal write": 300,
      },
      [PostgresMetrics.POSTGRES_MEMORY_METRIC]: { private: 10, shared: 20, file: 30 },
      [PostgresMetrics.POSTGRES_CPU_TIME_METRIC]: { user: 7, system: 2 },
      [PostgresMetrics.POSTGRES_TABLE_SIZE_METRIC]: { sensor_data: 5000, other: 700 },
    };
    for (const [metric, values] of Object.entries(expected)) {
      assert.deepEqual(await getValuesAsync(metric), values, metric);
    }
  });

  it("uses no unit that makes Prometheus rename a metric to a ratio", async () => {
    stopObserving = observePostgres(createSource());

    const collected = await telemetry.getMetricsAsync();

    assert.isNotEmpty(collected);
    for (const { descriptor } of collected) {
      assert.notEqual(descriptor.unit, "1", descriptor.name);
    }
  });

  it("leaves out memory and CPU when Postgres cannot report them", async () => {
    stopObserving = observePostgres(
      createSource({
        getPostgresMemoryAsync: sinon.stub().resolves(null),
        getPostgresCpuAsync: sinon.stub().resolves(null),
      }),
    );

    assert.deepEqual(await getValuesAsync(PostgresMetrics.POSTGRES_MEMORY_METRIC), {});
    assert.deepEqual(await getValuesAsync(PostgresMetrics.POSTGRES_CPU_TIME_METRIC), {});
    assert.deepEqual(await getValuesAsync(PostgresMetrics.POSTGRES_DEADLOCKS_METRIC), { "": 6 });
  });

  it("reports that Postgres stopped answering, and runs no other query", async () => {
    const source = createSource();
    stopObserving = observePostgres(source);
    assert.deepEqual(await getValuesAsync(PostgresMetrics.POSTGRES_UP_METRIC), { "": 1 });
    source.getPostgresActivityAsync.rejects(new Error("connection refused"));
    source.getPostgresIoAsync.resetHistory();

    assert.deepEqual(await getValuesAsync(PostgresMetrics.POSTGRES_UP_METRIC), { "": 0 });
    sinon.assert.notCalled(source.getPostgresIoAsync);
  });

  const metricsBySource: Record<
    Exclude<keyof PostgresSource, "getPostgresActivityAsync">,
    string
  > = {
    getPostgresIoAsync: PostgresMetrics.POSTGRES_IO_METRIC,
    getPostgresMemoryAsync: PostgresMetrics.POSTGRES_MEMORY_METRIC,
    getPostgresCpuAsync: PostgresMetrics.POSTGRES_CPU_TIME_METRIC,
    getTableSizesAsync: PostgresMetrics.POSTGRES_TABLE_SIZE_METRIC,
  };
  for (const [method, failedMetric] of Object.entries(metricsBySource)) {
    it(`still reports the other values when ${method} fails`, async () => {
      stopObserving = observePostgres(
        createSource({ [method]: sinon.stub().rejects(new Error("connection refused")) }),
      );

      for (const metric of Object.values(metricsBySource)) {
        const values = await getValuesAsync(metric);
        assert.equal(Object.keys(values).length === 0, metric === failedMetric, metric);
      }
    });
  }

  it("runs one query at a time", async () => {
    let running = 0;
    let mostRunning = 0;
    const source = createSource();
    for (const stub of Object.values(source)) {
      const value: unknown = await stub();
      stub.callsFake(async () => {
        mostRunning = Math.max(mostRunning, ++running);
        await new Promise((resolve) => setImmediate(resolve));
        running--;
        return value;
      });
    }
    stopObserving = observePostgres(source);

    await getValuesAsync(PostgresMetrics.POSTGRES_TABLE_SIZE_METRIC);

    assert.equal(mostRunning, 1);
  });

  it("does not query Postgres after it stops", async () => {
    const source = createSource();
    observePostgres(source)();

    assert.deepEqual(await getValuesAsync(PostgresMetrics.POSTGRES_IO_METRIC), {});
    sinon.assert.notCalled(source.getPostgresActivityAsync);
  });
});
