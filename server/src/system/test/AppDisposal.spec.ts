import { assert } from "chai";
import express, { Express } from "express";
import * as sinon from "sinon";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";
import { disposeAppAsync } from "../AppDisposal";

function createDisposable() {
  return { [Symbol.dispose]: sinon.stub() };
}

function createAsyncDisposable() {
  return { [Symbol.asyncDispose]: sinon.stub().resolves() };
}

describe("AppDisposal", () => {
  let app: Express;
  let knexConnection: { destroy: sinon.SinonStub };

  beforeEach(() => {
    app = express();
    knexConnection = { destroy: sinon.stub().resolves() };
  });

  afterEach(() => {
    sinon.restore();
  });

  it("closes the database when no services were registered", async () => {
    app.set(DI_KEYS.KnexConnection, knexConnection);

    await disposeAppAsync(app);

    assert.isTrue(knexConnection.destroy.calledOnce);
  });

  it("does nothing when neither services nor a database were registered", async () => {
    await disposeAppAsync(app);
  });

  it("disposes registered services and stops the cron jobs before closing the database", async () => {
    const mdnsService = createDisposable();
    const cronJobs = [
      DI_KEYS.DatabaseUpdateCronJob,
      DI_KEYS.AutomationsCronJob,
      DI_KEYS.PowerReadingsCronJob,
      DI_KEYS.BackupCronJob,
      DI_KEYS.HistoryPurgeCronJob,
      DI_KEYS.CameraMaintenanceCronJob,
    ].map((key) => {
      const cronJob = { stop: sinon.stub().resolves() };
      app.set(key, cronJob);
      return cronJob;
    });
    const asyncServices = [DI_KEYS.CameraManager, DI_KEYS.SensorList, DI_KEYS.OutputList].map(
      (key) => {
        const service = createAsyncDisposable();
        app.set(key, service);
        return service;
      },
    );
    const syncServices = [
      DI_KEYS.SystemStatusMonitor,
      DI_KEYS.EntityMonitor,
      DI_KEYS.NotificationActionManager,
      DI_KEYS.LogHistoryService,
      DI_KEYS.DebugLoggingService,
    ].map((key) => {
      const service = createDisposable();
      app.set(key, service);
      return service;
    });
    app.set(DI_KEYS.MdnsService, mdnsService);
    app.set(DI_KEYS.KnexConnection, knexConnection);

    await disposeAppAsync(app);

    assert.isTrue(mdnsService[Symbol.dispose].calledOnce);
    for (const cronJob of cronJobs) {
      assert.isTrue(cronJob.stop.calledOnce);
    }
    for (const service of asyncServices) {
      assert.isTrue(service[Symbol.asyncDispose].calledOnce);
      assert.isTrue(service[Symbol.asyncDispose].calledBefore(knexConnection.destroy));
    }
    for (const service of syncServices) {
      assert.isTrue(service[Symbol.dispose].calledOnce);
    }
    assert.isTrue(knexConnection.destroy.calledOnce);
  });

  it("disposes once when called again before the first disposal finishes", async () => {
    let finishOutputs: () => void = () => {};
    const outputList = {
      [Symbol.asyncDispose]: sinon
        .stub()
        .returns(new Promise<void>((resolve) => (finishOutputs = resolve))),
    };
    const esp32Connections = createAsyncDisposable();
    app.set(DI_KEYS.OutputList, outputList);
    app.set(DI_KEYS.ESP32Connections, esp32Connections);
    app.set(DI_KEYS.KnexConnection, knexConnection);

    const first = disposeAppAsync(app);
    const second = disposeAppAsync(app);
    await new Promise((resolve) => setImmediate(resolve));
    assert.isTrue(esp32Connections[Symbol.asyncDispose].notCalled);

    finishOutputs();
    await Promise.all([first, second]);
    assert.isTrue(outputList[Symbol.asyncDispose].calledOnce);
    assert.isTrue(esp32Connections[Symbol.asyncDispose].calledOnce);
    assert.isTrue(knexConnection.destroy.calledOnce);
  });

  it("logs a failed disposal and still closes the database", async () => {
    const logger = { error: sinon.stub() };
    const disposalError = new Error("camera failed to stop");
    app.set(DI_KEYS.Logger, logger);
    app.set(DI_KEYS.CameraManager, {
      [Symbol.asyncDispose]: sinon.stub().rejects(disposalError),
    });
    const sensorList = createAsyncDisposable();
    app.set(DI_KEYS.SensorList, sensorList);
    app.set(DI_KEYS.KnexConnection, knexConnection);

    await disposeAppAsync(app);

    assert.isTrue(logger.error.calledOnceWith(disposalError));
    assert.isTrue(sensorList[Symbol.asyncDispose].notCalled);
    assert.isTrue(knexConnection.destroy.calledOnce);
  });

  it("shuts telemetry down after the database closes", async () => {
    const outputList = createAsyncDisposable();
    const telemetry = { shutdown: sinon.stub().resolves() };
    app.set(DI_KEYS.OutputList, outputList);
    app.set(DI_KEYS.KnexConnection, knexConnection);
    app.set(DI_KEYS.Telemetry, telemetry);

    await disposeAppAsync(app);

    assert.isTrue(telemetry.shutdown.calledOnce);
    assert.isTrue(telemetry.shutdown.calledAfter(outputList[Symbol.asyncDispose]));
    assert.isTrue(telemetry.shutdown.calledAfter(knexConnection.destroy));
  });

  it("shuts telemetry down after a failed disposal", async () => {
    const telemetry = { shutdown: sinon.stub().resolves() };
    app.set(DI_KEYS.Logger, { error: sinon.stub() });
    app.set(DI_KEYS.CameraManager, {
      [Symbol.asyncDispose]: sinon.stub().rejects(new Error("camera failed to stop")),
    });
    app.set(DI_KEYS.Telemetry, telemetry);

    await disposeAppAsync(app);

    assert.isTrue(telemetry.shutdown.calledOnce);
  });

  it("stops profiling after the database closes and telemetry shuts down", async () => {
    const telemetry = { shutdown: sinon.stub().resolves() };
    const profiling = { stopAsync: sinon.stub().resolves() };
    app.set(DI_KEYS.KnexConnection, knexConnection);
    app.set(DI_KEYS.Telemetry, telemetry);
    app.set(DI_KEYS.Profiling, profiling);

    await disposeAppAsync(app);

    assert.isTrue(profiling.stopAsync.calledOnce);
    assert.isTrue(profiling.stopAsync.calledAfter(knexConnection.destroy));
    assert.isTrue(profiling.stopAsync.calledAfter(telemetry.shutdown));
  });

  it("stops profiling after a failed disposal", async () => {
    const profiling = { stopAsync: sinon.stub().resolves() };
    app.set(DI_KEYS.Logger, { error: sinon.stub() });
    app.set(DI_KEYS.CameraManager, {
      [Symbol.asyncDispose]: sinon.stub().rejects(new Error("camera failed to stop")),
    });
    app.set(DI_KEYS.Profiling, profiling);

    await disposeAppAsync(app);

    assert.isTrue(profiling.stopAsync.calledOnce);
  });
});
