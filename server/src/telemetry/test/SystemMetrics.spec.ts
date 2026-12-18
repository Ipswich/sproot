import { assert } from "chai";
import * as sinon from "sinon";
import {
  DATABASE_JOB_RUNS_METRIC,
  DATABASE_SIZE_METRIC,
  DB_CONNECTION_COUNT_METRIC,
  DB_CONNECTION_PENDING_CREATES_METRIC,
  DB_CONNECTION_PENDING_REQUESTS_METRIC,
  FILESYSTEM_USAGE_METRIC,
  observeSubcontrollerConnections,
  observeSystemStatus,
  SUBCONTROLLER_CONNECTION_STATE_METRIC,
  SystemStatusSource,
  TIMELAPSE_ARCHIVE_SIZE_METRIC,
  TIMELAPSE_GENERATION_DURATION_METRIC,
  TIMELAPSE_IMAGES_METRIC,
} from "../SystemMetrics";
import { InMemoryTelemetry } from "./InMemoryTelemetry";

function createSource(overrides: Partial<SystemStatusSource> = {}) {
  return {
    getDatabaseSizeBytesAsync: sinon.stub().resolves(2048),
    getDatabaseJobRunsAsync: sinon.stub().resolves([
      {
        id: 3,
        name: "policy_job_stat_history_retention",
        hypertable: null,
        successes: 0,
        failures: 2,
      },
      {
        id: 1002,
        name: "policy_refresh_continuous_aggregate",
        hypertable: "sensor_data_1h",
        successes: 7,
        failures: 1,
      },
    ]),
    getFilesystemUsageAsync: sinon
      .stub()
      .resolves({ mountpoint: "/", usedBytes: 600, freeBytes: 300, reservedBytes: 100 }),
    getConnectionPool: sinon
      .stub()
      .returns({ used: 1, free: 4, pendingAcquires: 2, pendingCreates: 3 }),
    getTimelapseImageCount: sinon.stub().returns(120),
    getTimelapseArchiveSizeBytesAsync: sinon.stub().resolves(4096),
    getLastTimelapseGenerationSeconds: sinon.stub().returns(42),
    ...overrides,
  };
}

describe("observeSystemStatus", () => {
  let telemetry: InMemoryTelemetry;
  let stopObserving: (() => void) | undefined;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
  });

  afterEach(async () => {
    stopObserving?.();
    stopObserving = undefined;
    await telemetry.unregisterAsync();
  });

  async function getValueAsync(metricName: string): Promise<number | undefined> {
    return (await telemetry.getDataPointsAsync(metricName))[0]?.value;
  }

  it("reports the database, its connection pool and the timelapses when collected", async () => {
    stopObserving = observeSystemStatus(createSource());

    const connections = await telemetry.getDataPointsAsync(DB_CONNECTION_COUNT_METRIC);

    assert.sameDeepMembers(
      connections.map((point): Record<string, unknown> => ({
        ...point.attributes,
        value: point.value,
      })),
      [
        {
          "db.client.connection.pool.name": "knex",
          "db.client.connection.state": "used",
          value: 1,
        },
        {
          "db.client.connection.pool.name": "knex",
          "db.client.connection.state": "idle",
          value: 4,
        },
      ],
    );
    assert.equal(await getValueAsync(DB_CONNECTION_PENDING_REQUESTS_METRIC), 2);
    assert.equal(await getValueAsync(DB_CONNECTION_PENDING_CREATES_METRIC), 3);
    assert.equal(await getValueAsync(DATABASE_SIZE_METRIC), 2048);
    assert.equal(await getValueAsync(TIMELAPSE_IMAGES_METRIC), 120);
    assert.equal(await getValueAsync(TIMELAPSE_ARCHIVE_SIZE_METRIC), 4096);
    assert.equal(await getValueAsync(TIMELAPSE_GENERATION_DURATION_METRIC), 42);
  });

  async function getPointsAsync(metricName: string) {
    return (await telemetry.getDataPointsAsync(metricName)).map(
      (point): Record<string, unknown> => ({ ...point.attributes, value: point.value }),
    );
  }

  it("reports each database job's runs by outcome, naming the hypertable when it has one", async () => {
    stopObserving = observeSystemStatus(createSource());

    assert.sameDeepMembers(await getPointsAsync(DATABASE_JOB_RUNS_METRIC), [
      {
        "sproot.database.job.id": 3,
        "sproot.database.job.name": "policy_job_stat_history_retention",
        "sproot.outcome": "success",
        value: 0,
      },
      {
        "sproot.database.job.id": 3,
        "sproot.database.job.name": "policy_job_stat_history_retention",
        "sproot.outcome": "failure",
        value: 2,
      },
      {
        "sproot.database.job.id": 1002,
        "sproot.database.job.name": "policy_refresh_continuous_aggregate",
        "sproot.database.job.hypertable": "sensor_data_1h",
        "sproot.outcome": "success",
        value: 7,
      },
      {
        "sproot.database.job.id": 1002,
        "sproot.database.job.name": "policy_refresh_continuous_aggregate",
        "sproot.database.job.hypertable": "sensor_data_1h",
        "sproot.outcome": "failure",
        value: 1,
      },
    ]);
  });

  it("reports the data filesystem's space by state", async () => {
    stopObserving = observeSystemStatus(createSource());

    assert.sameDeepMembers(await getPointsAsync(FILESYSTEM_USAGE_METRIC), [
      { "system.filesystem.mountpoint": "/", "system.filesystem.state": "used", value: 600 },
      { "system.filesystem.mountpoint": "/", "system.filesystem.state": "free", value: 300 },
      { "system.filesystem.mountpoint": "/", "system.filesystem.state": "reserved", value: 100 },
    ]);
  });

  it("still reports the other values when the job runs and filesystem fail to load", async () => {
    stopObserving = observeSystemStatus(
      createSource({
        getDatabaseJobRunsAsync: sinon.stub().rejects(new Error("relation does not exist")),
        getFilesystemUsageAsync: sinon.stub().rejects(new Error("ENOENT")),
      }),
    );

    assert.deepEqual(await telemetry.getDataPointsAsync(DATABASE_JOB_RUNS_METRIC), []);
    assert.deepEqual(await telemetry.getDataPointsAsync(FILESYSTEM_USAGE_METRIC), []);
    assert.equal(await getValueAsync(DATABASE_SIZE_METRIC), 2048);
  });

  it("leaves out the generation time before any timelapse has been generated", async () => {
    stopObserving = observeSystemStatus(
      createSource({ getLastTimelapseGenerationSeconds: sinon.stub().returns(null) }),
    );

    assert.deepEqual(await telemetry.getDataPointsAsync(TIMELAPSE_GENERATION_DURATION_METRIC), []);
    assert.equal(await getValueAsync(TIMELAPSE_IMAGES_METRIC), 120);
  });

  it("still reports the other values when the database size fails to load", async () => {
    stopObserving = observeSystemStatus(
      createSource({
        getDatabaseSizeBytesAsync: sinon.stub().rejects(new Error("connection refused")),
      }),
    );

    assert.deepEqual(await telemetry.getDataPointsAsync(DATABASE_SIZE_METRIC), []);
    assert.equal(await getValueAsync(TIMELAPSE_ARCHIVE_SIZE_METRIC), 4096);
    assert.equal(await getValueAsync(DB_CONNECTION_PENDING_REQUESTS_METRIC), 2);
  });

  it("reads the source only when metrics are collected, and not after it stops", async () => {
    const getConnectionPool = sinon
      .stub()
      .returns({ used: 0, free: 0, pendingAcquires: 0, pendingCreates: 0 });
    const stop = observeSystemStatus(createSource({ getConnectionPool }));

    assert.equal(getConnectionPool.callCount, 0);
    await telemetry.getMetricsAsync();
    assert.equal(getConnectionPool.callCount, 1);

    stop();
    await telemetry.getMetricsAsync();
    assert.equal(getConnectionPool.callCount, 1);
  });
});

describe("observeSubcontrollerConnections", () => {
  let telemetry: InMemoryTelemetry;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
  });

  afterEach(async () => {
    await telemetry.unregisterAsync();
  });

  async function getStatesAsync(subcontrollerId: number) {
    const points = await telemetry.getDataPointsAsync(SUBCONTROLLER_CONNECTION_STATE_METRIC);
    const states: Record<string, number> = {};
    for (const point of points) {
      if (point.attributes["sproot.subcontroller.id"] === subcontrollerId) {
        states[String(point.attributes["sproot.subcontroller.connection.state"])] = point.value;
      }
    }
    return states;
  }

  it("counts subcontrollers, so Prometheus does not name it as a ratio", async () => {
    const stop = observeSubcontrollerConnections(() => [[1, "connected"]]);

    const metric = (await telemetry.getMetricsAsync()).find(
      (candidate) => candidate.descriptor.name === SUBCONTROLLER_CONNECTION_STATE_METRIC,
    );

    assert.equal(metric?.descriptor.unit, "{subcontroller}");
    stop();
  });

  it("reports every state for each subcontroller, with 1 for the current one", async () => {
    let state: "connecting" | "connected" = "connecting";
    const stop = observeSubcontrollerConnections(() => [
      [1, state],
      [2, "unreachable"],
    ]);

    assert.deepEqual(await getStatesAsync(1), {
      connecting: 1,
      connected: 0,
      unreachable: 0,
      handshakeFailed: 0,
      oldFirmware: 0,
      notAdopted: 0,
    });
    state = "connected";
    const afterConnecting = await getStatesAsync(1);
    stop();

    assert.equal(afterConnecting["connecting"], 0);
    assert.equal(afterConnecting["connected"], 1);
    assert.equal((await getStatesAsync(2))["unreachable"], 1);
  });

  it("stops reading the states once it stops observing", async () => {
    const getStates = sinon.stub().returns([]);
    const stop = observeSubcontrollerConnections(getStates);

    await telemetry.getMetricsAsync();
    stop();
    await telemetry.getMetricsAsync();

    assert.equal(getStates.callCount, 1);
  });
});
