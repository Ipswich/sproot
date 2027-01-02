import { Knex } from "knex";
import { DeepStubbed, MockSprootDB } from "../../test/stubs";
import { ISystemRepository } from "../../database/repositories/system/ISystemRepository";
import { assert } from "chai";
import sinon from "sinon";
import { POSTGRES_IO_METRIC } from "../../telemetry/PostgresMetrics";
import { DatabaseStatusError, SystemStatusMonitor } from "../StatusMonitor";
import { CameraManager } from "../../camera/CameraManager";
import winston from "winston";
import { MemoryEventBus } from "../../eventbus/MemoryEventBus";
import { TimeExpressionResolver } from "../../automation/conditions/TimeExpressionResolver";
import { statfsSync } from "fs";
import {
  DATABASE_JOB_RUNS_METRIC,
  DATABASE_SIZE_METRIC,
  DB_CONNECTION_COUNT_METRIC,
  FILESYSTEM_USAGE_METRIC,
  TIMELAPSE_SIZE_METRIC,
} from "../../telemetry/SystemMetrics";
import { InMemoryTelemetry } from "../../telemetry/test/InMemoryTelemetry";

describe("ServerStatsManager", () => {
  const eventBus = new MemoryEventBus(
    winston.createLogger({ transports: [new winston.transports.Console({ silent: true })] }),
  );
  let sprootDBMock: MockSprootDB;
  let systemRepoMock: DeepStubbed<ISystemRepository>;
  let knexConnectionMock: Knex;

  beforeEach(() => {
    sprootDBMock = {
      system: {
        getDatabaseSizeAsync: sinon.stub().resolves(12345),
      },
      camera: {
        getAllAsync: sinon.stub().resolves([]),
        getByIdAsync: sinon.stub().resolves(null),
        addAsync: sinon.stub().resolves(1),
        updateAsync: sinon.stub().resolves(),
        deleteAsync: sinon.stub().resolves(),
      },
    } as unknown as MockSprootDB;
    systemRepoMock = {
      getDatabaseSizeAsync: sinon.stub().resolves(12345),
      getDatabaseJobRunsAsync: sinon.stub().resolves([]),
      getPostgresActivityAsync: sinon.stub().resolves({
        startedAt: new Date(0),
        connections: {},
      }),
      getPostgresIoAsync: sinon
        .stub()
        .resolves([{ object: "wal", readBytes: 0, writtenBytes: 512 }]),
      getPostgresMemoryAsync: sinon.stub().resolves(null),
      getPostgresCpuAsync: sinon.stub().resolves(null),
      getTableSizesAsync: sinon.stub().resolves([]),
    } as unknown as DeepStubbed<ISystemRepository>;
    knexConnectionMock = {
      client: {
        pool: {
          numUsed: sinon.stub().returns(1),
          numFree: sinon.stub().returns(2),
          numPendingAcquires: sinon.stub().returns(0),
          numPendingCreates: sinon.stub().returns(0),
        },
      },
    } as unknown as Knex;
  });

  it("returns stats with correct properties", async () => {
    await using manager = await CameraManager.createInstanceAsync(
      eventBus,
      sprootDBMock.camera,
      TimeExpressionResolver.createNoop(),
      winston.createLogger({
        transports: [new winston.transports.Console({ silent: true })],
      }),
    );
    await manager.regenerateAsync();
    using monitor = new SystemStatusMonitor(manager, systemRepoMock, knexConnectionMock);
    const stats = await monitor.getStatusAsync();

    assert.strictEqual(typeof stats.process.uptime, "number");
    assert.strictEqual(typeof stats.process.memoryUsage, "number");
    assert.strictEqual(typeof stats.process.heapUsage, "number");
    assert.strictEqual(typeof stats.process.cpuUsage, "number");
    assert.strictEqual(stats.database.size, 12345);
    assert.strictEqual(typeof stats.database.connectionsUsed, "number");
    assert.strictEqual(typeof stats.database.connectionsFree, "number");
    assert.strictEqual(typeof stats.database.pendingAcquires, "number");
    assert.strictEqual(typeof stats.database.pendingCreates, "number");
    assert.strictEqual(typeof stats.system.totalDiskSize, "number");
    assert.strictEqual(typeof stats.system.freeDiskSize, "number");
    assert.strictEqual(stats.timelapse.imageCount, 0);
    assert.strictEqual(stats.timelapse.directorySize, 0);
  });

  it("calls getDatabaseSizeAsync", async () => {
    await using manager = await CameraManager.createInstanceAsync(
      eventBus,
      sprootDBMock.camera,
      TimeExpressionResolver.createNoop(),
      winston.createLogger({
        transports: [new winston.transports.Console({ silent: true })],
      }),
    );
    await manager.regenerateAsync();
    using monitor = new SystemStatusMonitor(manager, systemRepoMock, knexConnectionMock);
    await monitor.getStatusAsync();
    assert.strictEqual(systemRepoMock.getDatabaseSizeAsync.calledOnce, true);
  });

  it("says when the database is what failed", async () => {
    const failure = new Error("down");
    systemRepoMock.getDatabaseSizeAsync.rejects(failure);
    using monitor = new SystemStatusMonitor(
      {} as unknown as CameraManager,
      systemRepoMock,
      knexConnectionMock,
    );

    const error = await monitor.getStatusAsync().catch((err: unknown) => err);

    assert.instanceOf(error, DatabaseStatusError);
    assert.equal(error.message, "down");
    assert.strictEqual(error.cause, failure);
  });

  it("reports its status as metrics, in bytes, until it is disposed", async () => {
    const telemetry = new InMemoryTelemetry();
    telemetry.register();
    try {
      const cameraManager = {
        getTimelapseImageCount: sinon.stub().returns(3),
        getTimelapseImageBytes: sinon.stub().returns(2048),
      } as unknown as CameraManager;
      systemRepoMock.getDatabaseJobRunsAsync.resolves([
        { id: 1, name: "policy_retention", hypertable: "sensor_data", successes: 4, failures: 0 },
      ]);
      const monitor = new SystemStatusMonitor(cameraManager, systemRepoMock, knexConnectionMock);

      const [databaseSize] = await telemetry.getDataPointsAsync(DATABASE_SIZE_METRIC);
      const [timelapseSize] = await telemetry.getDataPointsAsync(TIMELAPSE_SIZE_METRIC);
      const jobRuns = await telemetry.getSumValuesAsync(DATABASE_JOB_RUNS_METRIC, "sproot.outcome");
      const filesystem = await telemetry.getDataPointsAsync(FILESYSTEM_USAGE_METRIC);
      const connections = await telemetry.getSumValuesAsync(
        DB_CONNECTION_COUNT_METRIC,
        "db.client.connection.state",
      );
      const [postgresIo] = await telemetry.getDataPointsAsync(POSTGRES_IO_METRIC);
      const readsBeforeDispose = systemRepoMock.getDatabaseSizeAsync.callCount;
      const postgresReadsBeforeDispose = systemRepoMock.getPostgresIoAsync.callCount;
      monitor[Symbol.dispose]();
      await telemetry.getMetricsAsync();

      assert.equal(databaseSize?.value, 12345 * 1024 * 1024);
      assert.equal(timelapseSize?.value, 2048);
      assert.deepEqual(connections, { used: 1, idle: 2 });
      assert.deepEqual(jobRuns, { success: 4, failure: 0 });
      const root = statfsSync("/");
      assert.equal(
        filesystem.reduce((total, point) => total + point.value, 0),
        root.blocks * root.bsize,
      );
      assert.isTrue(
        filesystem.every((point) => point.attributes["system.filesystem.mountpoint"] === "/"),
      );
      assert.equal(systemRepoMock.getDatabaseSizeAsync.callCount, readsBeforeDispose);
      assert.equal(postgresIo?.attributes["sproot.postgres.io.object"], "wal");
      assert.equal(systemRepoMock.getPostgresIoAsync.callCount, postgresReadsBeforeDispose);
    } finally {
      await telemetry.unregisterAsync();
    }
  });
});
