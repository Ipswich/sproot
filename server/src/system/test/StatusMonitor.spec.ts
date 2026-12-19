import { Knex } from "knex";
import { DeepStubbed, MockSprootDB } from "../../test/stubs";
import { ISystemRepository } from "../../database/repositories/system/ISystemRepository";
import { assert } from "chai";
import sinon from "sinon";
import { SystemStatusMonitor } from "../StatusMonitor";
import { CameraManager } from "../../camera/CameraManager";
import ImageCapture from "../../camera/ImageCapture";
import winston from "winston";
import { MemoryEventBus } from "../../eventbus/MemoryEventBus";
import { TimeExpressionResolver } from "../../automation/conditions/TimeExpressionResolver";
import { statfsSync } from "fs";
import {
  DATABASE_JOB_RUNS_METRIC,
  DATABASE_SIZE_METRIC,
  DB_CONNECTION_COUNT_METRIC,
  FILESYSTEM_USAGE_METRIC,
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
    sinon.stub(ImageCapture.prototype, "getTimelapseArchiveSizeAsync").resolves(0);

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
    assert.isAtMost(stats.timelapse.directorySize ?? 0, 0.001);
    assert.strictEqual(stats.timelapse.lastArchiveGenerationDuration, null);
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

  it("reports its status as metrics, in bytes, until it is disposed", async () => {
    const telemetry = new InMemoryTelemetry();
    telemetry.register();
    try {
      const cameraManager = {
        getTimelapseImageCount: sinon.stub().returns(3),
        getTimelapseArchiveSizeAsync: sinon.stub().resolves(2),
        getLastTimelapseGenerationDuration: sinon.stub().returns(null),
      } as unknown as CameraManager;
      systemRepoMock.getDatabaseJobRunsAsync.resolves([
        { id: 1, name: "policy_retention", hypertable: "sensor_data", successes: 4, failures: 0 },
      ]);
      const monitor = new SystemStatusMonitor(cameraManager, systemRepoMock, knexConnectionMock);

      const [databaseSize] = await telemetry.getDataPointsAsync(DATABASE_SIZE_METRIC);
      const jobRuns = await telemetry.getSumValuesAsync(DATABASE_JOB_RUNS_METRIC, "sproot.outcome");
      const filesystem = await telemetry.getDataPointsAsync(FILESYSTEM_USAGE_METRIC);
      const connections = await telemetry.getSumValuesAsync(
        DB_CONNECTION_COUNT_METRIC,
        "db.client.connection.state",
      );
      const readsBeforeDispose = systemRepoMock.getDatabaseSizeAsync.callCount;
      monitor[Symbol.dispose]();
      await telemetry.getMetricsAsync();

      assert.equal(databaseSize?.value, 12345 * 1024 * 1024);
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
    } finally {
      await telemetry.unregisterAsync();
    }
  });
});
