import fs from "fs";
import os from "os";
import path from "path";
import { assert } from "chai";
import { describe, it, beforeEach, afterEach } from "mocha";
import sinon, { type SinonSandbox } from "sinon";
import type { SinonFakeTimers } from "sinon";
import winston from "winston";
import { CameraManager } from "../CameraManager";
import ImageCapture from "../ImageCapture";
import { createCameraRequestHeaders } from "../CameraRequestHeaders";
import CameraFileCleanup from "../CameraFileCleanup";
import { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import { ICameraRepository } from "../../database/repositories/camera/ICameraRepository";
import { MemoryEventBus } from "../../eventbus/MemoryEventBus";
import { TimeExpressionResolver } from "../../automation/conditions/TimeExpressionResolver";
import { Span, trace } from "@opentelemetry/api";
import { InMemoryTelemetry } from "../../telemetry/test/InMemoryTelemetry";

describe("CameraManager", () => {
  let sandbox: SinonSandbox;
  let clock: SinonFakeTimers | null;
  let logger: winston.Logger;
  let createdManagers: CameraManager[];
  let discardFiles: sinon.SinonStub;
  let setAsideFiles: sinon.SinonStub;
  let cleanUpFiles: sinon.SinonStub;

  const cameraSettings: SDBCameraSettings = {
    id: 1,
    enabled: true,
    name: "Pi Camera",
    captureUrl: "http://camera:3002/capture",
    streamUrl: "http://camera:3002/stream.mjpg",
    healthUrl: "http://camera:3002/health",
    latestImageRefreshIntervalSeconds: 60,
    timelapseEnabled: false,
    imageRetentionDays: 7,
    imageRetentionSize: 1024,
    timelapseInterval: null,
    timelapseStartTime: null,
    timelapseEndTime: null,
  };

  const createManager = async (
    settings: SDBCameraSettings[] = [],
    overrides?: Partial<ICameraRepository>,
  ) => {
    const cameraRepository: ICameraRepository = {
      getAllAsync: sandbox.stub().resolves(settings),
      getByIdAsync: sandbox.stub().callsFake(async (id: number) => {
        return settings.find((setting) => setting.id === id) ?? null;
      }),
      addAsync: sandbox.stub().resolves(2),
      updateAsync: sandbox.stub().resolves(),
      deleteAsync: sandbox.stub().resolves(),
      ...(overrides ?? {}),
    };

    const eventBus = new MemoryEventBus(logger);
    const manager = await CameraManager.createInstanceAsync(
      eventBus,
      cameraRepository,
      TimeExpressionResolver.createNoop(),
      logger,
    );
    createdManagers.push(manager);
    return { manager, cameraRepository };
  };

  const createDeferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((innerResolve) => {
      resolve = innerResolve;
    });

    return { promise, resolve };
  };

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    clock = null;
    logger = winston.createLogger({ silent: true });
    sandbox.stub(process, "env").value({ ...process.env, INTERSERVICE_AUTHENTICATION_KEY: "key" });
    createdManagers = [];
    sandbox.stub(ImageCapture.prototype, "captureLatestImageAsync").resolves();
    sandbox.stub(ImageCapture.prototype, "runImageRetentionAsync").resolves();
    sandbox.stub(ImageCapture.prototype, "initializeAsync").resolves();
    sandbox.stub(ImageCapture.prototype, "updateTimelapseSettings");
    sandbox.stub(ImageCapture.prototype, "getTimelapseDaysAsync").resolves([]);
    // The real methods would move or delete the files of cameras in the server's image directory.
    discardFiles = sandbox.stub(CameraFileCleanup.prototype, "discardAsync").resolves();
    setAsideFiles = sandbox.stub(CameraFileCleanup.prototype, "setAsideAsync").resolves();
    cleanUpFiles = sandbox.stub(CameraFileCleanup.prototype, "runAsync").resolves();
  });

  afterEach(async () => {
    for (const manager of createdManagers.reverse()) {
      await manager[Symbol.asyncDispose]();
    }
    clock?.restore();
    sandbox.restore();
  });

  it("stores loaded camera settings as a list", async () => {
    const manager = (await createManager([cameraSettings])).manager;

    assert.deepEqual(manager.cameraSettings, [cameraSettings]);
  });

  it("sends the token when fetching the stream and health", async () => {
    const { manager } = await createManager([cameraSettings]);
    const fetchStub = sandbox.stub(globalThis, "fetch").resolves(new Response("ok"));

    await manager.fetchStreamAsync(1);
    await manager.fetchHealthAsync(1);

    const headers = createCameraRequestHeaders();
    assert.match(headers["Authorization"]!, /^Bearer [0-9a-f]{64}$/);
    assert.deepEqual(fetchStub.args, [
      [cameraSettings.streamUrl, { method: "GET", headers }],
      [cameraSettings.healthUrl, { method: "GET", headers }],
    ]);
  });

  it("schedules timelapse captures outside the trace of the request that changed the settings", async () => {
    const telemetry = new InMemoryTelemetry();
    telemetry.register();
    try {
      const { manager } = await createManager([cameraSettings]);
      const activeWhileScheduling: (Span | undefined)[] = [];
      (ImageCapture.prototype.updateTimelapseSettings as sinon.SinonStub).callsFake(() => {
        activeWhileScheduling.push(trace.getActiveSpan());
      });

      await trace
        .getTracer("test")
        .startActiveSpan("PATCH /api/v2/camera/:id", (span) =>
          manager.regenerateAsync().finally(() => span.end()),
        );

      assert.deepEqual(activeWhileScheduling, [undefined]);
    } finally {
      await telemetry.unregisterAsync();
    }
  });

  it("returns an empty list when no camera settings are found", async () => {
    const manager = (await createManager()).manager;

    assert.deepEqual(manager.cameraSettings, []);
  });

  it("delegates latest image access by camera id", async () => {
    const latestImage = Buffer.from("latest-image");
    const getLatestImageAsyncStub = sandbox
      .stub(ImageCapture.prototype, "getLatestImageAsync")
      .resolves(latestImage);

    const manager = (await createManager([cameraSettings])).manager;

    assert.equal(await manager.getLatestImageAsync(1), latestImage);
    assert.isTrue(getLatestImageAsyncStub.calledOnce);
  });

  it("captures a fresh image on demand and returns it", async () => {
    const latestImage = Buffer.from("latest-image");
    const captureLatestImageAsyncStub = ImageCapture.prototype
      .captureLatestImageAsync as sinon.SinonStub;
    captureLatestImageAsyncStub.resolves(true);
    const getLatestImageAsyncStub = sandbox
      .stub(ImageCapture.prototype, "getLatestImageAsync")
      .resolves(latestImage);

    const manager = (await createManager([cameraSettings])).manager;

    assert.equal(await manager.captureLatestImageAsync(1), latestImage);
    assert.isTrue(
      captureLatestImageAsyncStub.calledWithExactly(
        cameraSettings.captureUrl,
        createCameraRequestHeaders(),
      ),
    );
    assert.isTrue(getLatestImageAsyncStub.called);
  });

  it("opens the archive of the requested camera, and none for an unknown camera", async () => {
    const openArchive = sandbox
      .stub(ImageCapture.prototype, "openTimelapseArchiveAsync")
      .resolves({ status: "busy" });
    const { manager } = await createManager([cameraSettings]);
    const range = { from: "2026-03-01" };

    assert.deepEqual(await manager.openTimelapseArchiveAsync(1, range), { status: "busy" });
    assert.isTrue(openArchive.calledOnceWithExactly(range));
    assert.deepEqual(await manager.openTimelapseArchiveAsync(99), { status: "empty" });
    assert.isTrue(openArchive.calledOnce);
  });

  it("applies image retention before opening an archive, unless the camera is disabled", async () => {
    const openArchive = sandbox
      .stub(ImageCapture.prototype, "openTimelapseArchiveAsync")
      .resolves({ status: "empty" });
    const { manager } = await createManager([
      cameraSettings,
      { ...cameraSettings, id: 2, enabled: false },
    ]);
    const runRetention = ImageCapture.prototype.runImageRetentionAsync as sinon.SinonStub;
    runRetention.resetHistory();

    await manager.openTimelapseArchiveAsync(1);
    assert.isTrue(runRetention.calledOnceWithExactly(1024, 7));
    assert.isTrue(runRetention.calledBefore(openArchive));

    await manager.openTimelapseArchiveAsync(2);
    assert.isTrue(runRetention.calledOnce);
    assert.isTrue(openArchive.calledTwice);
  });

  it("totals timelapse images across cameras", async () => {
    sandbox.stub(ImageCapture.prototype, "getTimelapseImageCount").returns(3);
    sandbox.stub(ImageCapture.prototype, "getTimelapseImageBytes").returns(100);
    const { manager } = await createManager([cameraSettings, { ...cameraSettings, id: 2 }]);

    assert.equal(manager.getTimelapseImageCount(), 6);
    assert.equal(manager.getTimelapseImageBytes(), 200);
  });

  it("initializes each camera once, even when settings change", async () => {
    const { manager } = await createManager([cameraSettings]);

    await manager.regenerateAsync();

    assert.isTrue((ImageCapture.prototype.initializeAsync as sinon.SinonStub).calledOnce);
  });

  it("creates a new camera settings row", async () => {
    const { manager, cameraRepository } = await createManager([cameraSettings]);

    const created = await manager.addCameraSettingsAsync({
      enabled: true,
      name: "Second Camera",
      captureUrl: "http://camera-2:3002/capture",
      streamUrl: "http://camera-2:3002/stream.mjpg",
      healthUrl: "http://camera-2:3002/health",
      latestImageRefreshIntervalSeconds: 60,
      timelapseEnabled: false,
      imageRetentionDays: 7,
      imageRetentionSize: 512,
      timelapseInterval: null,
      timelapseStartTime: null,
      timelapseEndTime: null,
    });

    assert.equal(created.id, 2);
    assert.isTrue((cameraRepository.addAsync as sinon.SinonStub).calledOnce);
  });

  it("updates a camera when it exists", async () => {
    const { manager, cameraRepository } = await createManager([cameraSettings]);

    const updated = await manager.updateCameraSettingsAsync({
      ...cameraSettings,
      name: "Updated Camera",
    });

    assert.equal(updated?.name, "Updated Camera");
    assert.isTrue((cameraRepository.updateAsync as sinon.SinonStub).calledOnce);
  });

  it("keeps the settings that an update leaves out", async () => {
    const { manager, cameraRepository } = await createManager([cameraSettings]);

    const updated = await manager.updateCameraSettingsAsync({ id: 1, name: "Updated Camera" });

    const expected = { ...cameraSettings, name: "Updated Camera" };
    assert.deepEqual(updated, expected);
    assert.deepEqual((cameraRepository.updateAsync as sinon.SinonStub).firstCall.args, [expected]);
  });

  it("returns null when updating a missing camera", async () => {
    const { manager } = await createManager([]);

    const updated = await manager.updateCameraSettingsAsync(cameraSettings);

    assert.isNull(updated);
  });

  it("deletes a camera when it exists", async () => {
    const { manager, cameraRepository } = await createManager([cameraSettings]);

    const deleted = await manager.deleteCameraSettingsAsync(1);

    assert.isTrue(deleted);
    assert.isTrue((cameraRepository.deleteAsync as sinon.SinonStub).calledOnceWithExactly(1));
  });

  it("refreshes latest images using each camera's configured interval", async () => {
    clock = sinon.useFakeTimers({
      now: new Date("2026-01-01T00:00:00.000Z"),
      shouldAdvanceTime: false,
      toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    });
    const captureLatestImageAsyncStub = ImageCapture.prototype
      .captureLatestImageAsync as sinon.SinonStub;
    const cameraOne = {
      ...cameraSettings,
      latestImageRefreshIntervalSeconds: 5,
    };
    const cameraTwo = {
      ...cameraSettings,
      id: 2,
      name: "Slow Camera",
      captureUrl: "http://camera-2:3002/capture",
      latestImageRefreshIntervalSeconds: 60,
    };

    await createManager([cameraOne, cameraTwo]);
    captureLatestImageAsyncStub.resetHistory();

    await clock.tickAsync(4_000);
    assert.equal(captureLatestImageAsyncStub.callCount, 0);

    await clock.tickAsync(1_000);
    assert.equal(captureLatestImageAsyncStub.callCount, 1);
    assert.isTrue(
      captureLatestImageAsyncStub.firstCall.calledWithExactly(
        cameraOne.captureUrl,
        createCameraRequestHeaders(),
      ),
    );

    await clock.tickAsync(55_000);
    assert.equal(captureLatestImageAsyncStub.callCount, 13);
    assert.deepEqual(
      captureLatestImageAsyncStub.getCalls().map((call) => call.args[0]),
      [
        "http://camera:3002/capture",
        "http://camera:3002/capture",
        "http://camera:3002/capture",
        "http://camera:3002/capture",
        "http://camera:3002/capture",
        "http://camera:3002/capture",
        "http://camera:3002/capture",
        "http://camera:3002/capture",
        "http://camera:3002/capture",
        "http://camera:3002/capture",
        "http://camera:3002/capture",
        "http://camera:3002/capture",
        "http://camera-2:3002/capture",
      ],
    );
  });

  it("runs latest image capture in parallel across cameras", async () => {
    clock = sinon.useFakeTimers({
      now: new Date("2026-01-01T00:00:00.000Z"),
      shouldAdvanceTime: false,
      toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    });
    const captureLatestImageAsyncStub = ImageCapture.prototype
      .captureLatestImageAsync as sinon.SinonStub;
    await createManager([
      {
        ...cameraSettings,
        latestImageRefreshIntervalSeconds: 1,
      },
      {
        ...cameraSettings,
        id: 2,
        name: "Second Camera",
        captureUrl: "http://camera-2:3002/capture",
        latestImageRefreshIntervalSeconds: 1,
      },
    ]);

    const firstDeferred = createDeferred();
    const secondDeferred = createDeferred();
    captureLatestImageAsyncStub.onFirstCall().returns(firstDeferred.promise);
    captureLatestImageAsyncStub.onSecondCall().returns(secondDeferred.promise);
    captureLatestImageAsyncStub.resetHistory();

    clock.tick(1_000);

    assert.equal(captureLatestImageAsyncStub.callCount, 2);

    firstDeferred.resolve();
    secondDeferred.resolve();
    await Promise.resolve();
  });

  it("runs image retention when settings change, except for a disabled camera", async () => {
    const retention = ImageCapture.prototype.runImageRetentionAsync as sinon.SinonStub;
    const { manager } = await createManager([
      cameraSettings,
      { ...cameraSettings, id: 2, enabled: false },
    ]);
    retention.resetHistory();

    await manager.regenerateAsync();

    assert.isTrue(retention.calledOnce);
  });

  describe("camera files", () => {
    it("discards a camera's files once it is deleted and disposed", async () => {
      const dispose = sandbox.spy(ImageCapture.prototype, Symbol.dispose as never);
      const settings = [cameraSettings];
      const { manager, cameraRepository } = await createManager(settings);
      (cameraRepository.deleteAsync as sinon.SinonStub).callsFake(async () => {
        settings.length = 0;
      });

      assert.isTrue(await manager.deleteCameraSettingsAsync(1));

      assert.isTrue(discardFiles.calledOnceWithExactly(1));
      assert.isTrue((dispose as sinon.SinonSpy).calledBefore(discardFiles));
      assert.isFalse(await manager.deleteCameraSettingsAsync(9));
      assert.isTrue(discardFiles.calledOnce);
    });

    it("disposes a camera deleted while an earlier change is still being applied", async () => {
      let settings = [1, 2, 3].map((id) => ({ ...cameraSettings, id }));
      const { manager, cameraRepository } = await createManager([], {
        getAllAsync: sandbox.stub().callsFake(async () => settings),
        getByIdAsync: sandbox
          .stub()
          .callsFake(async (id: number) => settings.find((setting) => setting.id === id) ?? null),
        deleteAsync: sandbox.stub().callsFake(async (id: number) => {
          settings = settings.filter((setting) => setting.id !== id);
        }),
      });
      const managedWhenDiscarded: number[][] = [];
      discardFiles.callsFake(async () => {
        managedWhenDiscarded.push(manager.cameraSettings.map(({ id }) => id));
      });
      const { promise: slowLoad, resolve: finishLoad } = createDeferred();
      const staleSettings = settings.filter(({ id }) => id !== 1);
      (cameraRepository.getAllAsync as sinon.SinonStub).onSecondCall().callsFake(async () => {
        await slowLoad;
        return staleSettings;
      });

      const first = manager.deleteCameraSettingsAsync(1);
      await new Promise((resolve) => setImmediate(resolve));
      const second = manager.deleteCameraSettingsAsync(2);
      await new Promise((resolve) => setImmediate(resolve));
      assert.isTrue(discardFiles.notCalled);
      finishLoad();
      await Promise.all([first, second]);

      assert.deepEqual(
        manager.cameraSettings.map(({ id }) => id),
        [3],
      );
      assert.isTrue(discardFiles.calledWithExactly(2));
      assert.deepEqual(managedWhenDiscarded.at(-1), [3]);
    });

    it("does not wait for a slow camera to answer before deleting another", async () => {
      const settings = [cameraSettings, { ...cameraSettings, id: 2 }];
      const { manager, cameraRepository } = await createManager(settings);
      const { promise: slowCapture, resolve: finishCapture } = createDeferred();
      (ImageCapture.prototype.captureLatestImageAsync as sinon.SinonStub).returns(slowCapture);
      (cameraRepository.deleteAsync as sinon.SinonStub).callsFake(async (id: number) => {
        settings.splice(
          settings.findIndex((setting) => setting.id === id),
          1,
        );
      });

      const update = manager.regenerateAsync();
      await new Promise((resolve) => setImmediate(resolve));
      assert.isTrue(await manager.deleteCameraSettingsAsync(2));

      assert.isTrue(discardFiles.calledOnceWithExactly(2));
      finishCapture();
      await update;
    });

    it("disposes a camera loaded by an update that is still running at shutdown", async () => {
      const { manager, cameraRepository } = await createManager([]);
      const { promise: slowLoad, resolve: finishLoad } = createDeferred();
      (cameraRepository.getAllAsync as sinon.SinonStub).onSecondCall().callsFake(async () => {
        await slowLoad;
        return [cameraSettings];
      });
      const dispose = sandbox.spy(
        ImageCapture.prototype,
        Symbol.dispose as never,
      ) as sinon.SinonSpy;

      const update = manager.regenerateAsync();
      await new Promise((resolve) => setImmediate(resolve));
      const shutdown = manager[Symbol.asyncDispose]();
      finishLoad();
      await Promise.all([update, shutdown]);

      assert.isTrue(dispose.calledOnce);
      assert.isEmpty(manager.cameraSettings);
    });

    it("applies later changes after an update fails", async () => {
      const { manager, cameraRepository } = await createManager([cameraSettings]);
      (cameraRepository.getAllAsync as sinon.SinonStub)
        .onSecondCall()
        .rejects(new Error("database unavailable"));

      const error = await manager.regenerateAsync().catch((e: Error) => e);
      assert.instanceOf(error, Error);
      await manager.regenerateAsync();

      assert.equal((cameraRepository.getAllAsync as sinon.SinonStub).callCount, 3);
    });

    it("keeps the files when the camera cannot be deleted", async () => {
      const { manager } = await createManager([cameraSettings], {
        deleteAsync: sandbox.stub().rejects(new Error("database unavailable")),
      });

      const error = await manager.deleteCameraSettingsAsync(1).catch((e: Error) => e);

      assert.instanceOf(error, Error);
      assert.isTrue(discardFiles.notCalled);
    });

    it("sets aside earlier files before a new camera is loaded", async () => {
      const { manager, cameraRepository } = await createManager([]);
      const load = cameraRepository.getAllAsync as sinon.SinonStub;
      load.resetHistory();

      await manager.addCameraSettingsAsync(cameraSettings);

      assert.isTrue(setAsideFiles.calledOnceWithExactly(2));
      assert.isTrue(setAsideFiles.calledBefore(load));
    });

    it("still adds and deletes cameras when their files cannot be moved", async () => {
      setAsideFiles.rejects(new Error("read-only"));
      discardFiles.rejects(new Error("read-only"));
      const errorSpy = sandbox.spy(logger, "error");
      const { manager } = await createManager([cameraSettings]);

      assert.equal((await manager.addCameraSettingsAsync(cameraSettings)).id, 2);
      assert.isTrue(await manager.deleteCameraSettingsAsync(1));

      assert.equal(errorSpy.callCount, 2);
    });

    it("cleans up during scheduled maintenance, keeping the files of disabled cameras", async () => {
      const { manager } = await createManager([
        cameraSettings,
        { ...cameraSettings, id: 2, enabled: false },
      ]);

      await manager.runScheduledMaintenanceAsync();

      assert.isTrue(cleanUpFiles.calledOnceWithExactly([1, 2]));
    });

    it("does not clean up when the cameras cannot be read", async () => {
      const { manager, cameraRepository } = await createManager([cameraSettings]);
      (cameraRepository.getAllAsync as sinon.SinonStub).rejects(new Error("database unavailable"));

      const error = await manager.runScheduledMaintenanceAsync().catch((e: Error) => e);

      assert.instanceOf(error, Error);
      assert.isTrue(cleanUpFiles.notCalled);
    });
  });

  describe("timelapse videos", () => {
    const originalPath = process.env["PATH"];
    let binDirectory: string;

    beforeEach(() => {
      binDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "camera-manager-test-"));
      fs.writeFileSync(path.join(binDirectory, "ffmpeg"), "#!/bin/sh\n", { mode: 0o755 });
      process.env["PATH"] = `${binDirectory}:${originalPath}`;
    });

    afterEach(() => {
      process.env["PATH"] = originalPath;
      fs.rmSync(binDirectory, { recursive: true, force: true });
    });

    /** Gives each camera pending days, which become ready once encoded unless they are in `failing`. */
    function stubPendingDays(pending: Record<number, string[]>, failing: string[] = []) {
      const encoded: string[] = [];
      let running = 0;
      let mostRunning = 0;
      const captures: ImageCapture[] = [];
      const getCameraId = (capture: ImageCapture) => {
        if (!captures.includes(capture)) {
          captures.push(capture);
        }
        return captures.indexOf(capture) + 1;
      };
      (ImageCapture.prototype.getTimelapseDaysAsync as sinon.SinonStub).callsFake(async function (
        this: ImageCapture,
      ) {
        const id = getCameraId(this);
        return (pending[id] ?? []).map((day) => ({
          day,
          video: encoded.includes(`${id}/${day}`) ? "ready" : "pending",
        }));
      });
      const encode = sandbox
        .stub(ImageCapture.prototype, "encodeTimelapseVideoAsync")
        .callsFake(async function (this: ImageCapture, day: string) {
          mostRunning = Math.max(mostRunning, ++running);
          await new Promise((resolve) => setImmediate(resolve));
          running--;
          if (failing.includes(day)) {
            throw new Error("encoding failed");
          }
          encoded.push(`${getCameraId(this)}/${day}`);
        });
      return { encode, encoded, getMostRunning: () => mostRunning };
    }

    async function waitUntilAsync(condition: () => boolean): Promise<void> {
      const deadline = performance.now() + 1500;
      while (!condition() && performance.now() < deadline) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      assert.isTrue(condition());
    }

    it("encodes every camera's pending days one at a time, newest first", async () => {
      const { encoded, getMostRunning } = stubPendingDays({
        1: ["2026-01-01", "2026-01-03"],
        2: ["2026-01-02"],
      });

      await createManager([cameraSettings, { ...cameraSettings, id: 2 }]);
      await waitUntilAsync(() => encoded.length === 3);

      assert.deepEqual(encoded, ["1/2026-01-03", "2/2026-01-02", "1/2026-01-01"]);
      assert.equal(getMostRunning(), 1);
    });

    it("moves on from a day that fails, and tries it again in the next run", async () => {
      const { encode, encoded } = stubPendingDays({ 1: ["2026-01-01", "2026-01-02"] }, [
        "2026-01-02",
      ]);
      const errorSpy = sandbox.spy(logger, "error");

      const { manager } = await createManager([cameraSettings]);
      await waitUntilAsync(() => encoded.length === 1);
      assert.deepEqual(
        encode.args.map(([day]) => day),
        ["2026-01-02", "2026-01-01"],
      );
      assert.isTrue(errorSpy.calledOnce);

      await waitUntilAsync(() => {
        void manager.regenerateAsync();
        return encode.callCount === 3;
      });
      assert.equal(encode.lastCall.args[0], "2026-01-02");
    });

    it("encodes the remaining days of a disabled camera", async () => {
      const { encoded } = stubPendingDays({ 1: ["2026-01-01"] });

      await createManager([{ ...cameraSettings, enabled: false }]);
      await waitUntilAsync(() => encoded.length === 1);

      assert.deepEqual(encoded, ["1/2026-01-01"]);
    });

    it("warns once and does not encode when ffmpeg is not installed", async () => {
      process.env["PATH"] = path.join(binDirectory, "missing");
      const { encode } = stubPendingDays({ 1: ["2026-01-01"] });
      const warnSpy = sandbox.spy(logger, "warn");
      const getWarnings = () =>
        warnSpy.args.filter(([message]) => String(message).includes("ffmpeg is not installed"));

      const { manager } = await createManager([cameraSettings]);
      await waitUntilAsync(() => getWarnings().length === 1);
      await manager.regenerateAsync();
      await new Promise((resolve) => setTimeout(resolve, 50));

      assert.lengthOf(getWarnings(), 1);
      assert.equal(encode.callCount, 0);
    });

    it("stops an encode in progress when disposed", async () => {
      stubPendingDays({ 1: ["2026-01-01"] });
      let signal: AbortSignal | undefined;
      (ImageCapture.prototype.encodeTimelapseVideoAsync as sinon.SinonStub).callsFake(
        (_day: string, encodeSignal: AbortSignal) =>
          new Promise<void>((_resolve, reject) => {
            signal = encodeSignal;
            encodeSignal.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      );
      const { manager } = await createManager([cameraSettings]);
      await waitUntilAsync(() => signal !== undefined);

      await manager[Symbol.asyncDispose]();

      assert.isTrue(signal?.aborted);
    });

    it("runs maintenance within a minute of a camera's window closing", async () => {
      clock = sinon.useFakeTimers({
        now: new Date("2026-01-01T00:10:30.000Z"),
        toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
      });
      const openDay = sandbox
        .stub(ImageCapture.prototype, "getOpenTimelapseDay")
        .returns("2026-01-01");
      const retention = ImageCapture.prototype.runImageRetentionAsync as sinon.SinonStub;
      await createManager([cameraSettings]);
      retention.resetHistory();

      await clock.tickAsync(60 * 1000);
      assert.equal(retention.callCount, 0);

      openDay.returns(null);
      await clock.tickAsync(60 * 1000);
      assert.equal(retention.callCount, 1);

      await clock.tickAsync(60 * 1000);
      assert.equal(retention.callCount, 1);
    });

    it("checks for closed windows between whole minutes, when no hourly maintenance starts", async () => {
      clock = sinon.useFakeTimers({
        now: new Date("2026-01-01T00:30:50.000Z"),
        toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
      });
      const openDay = sandbox
        .stub(ImageCapture.prototype, "getOpenTimelapseDay")
        .returns("2026-01-01");
      const retention = ImageCapture.prototype.runImageRetentionAsync as sinon.SinonStub;
      await createManager([cameraSettings]);
      retention.resetHistory();
      openDay.returns(null);

      await clock.tickAsync(30 * 1000);
      assert.equal(retention.callCount, 0);

      await clock.tickAsync(30 * 1000);
      assert.equal(retention.callCount, 1);
    });

    it("applies image retention before opening a video, and has none for an unknown camera", async () => {
      const openStub = sandbox
        .stub(ImageCapture.prototype, "openTimelapseVideoAsync")
        .resolves({ status: "busy" });
      const retention = ImageCapture.prototype.runImageRetentionAsync as sinon.SinonStub;
      const { manager } = await createManager([cameraSettings]);
      retention.resetHistory();

      assert.deepEqual(await manager.openTimelapseVideoAsync(1, { from: "2026-01-01" }), {
        status: "busy",
      });
      assert.isTrue(retention.calledOnceWithExactly(1024, 7));
      assert.isTrue(retention.calledBefore(openStub));
      assert.deepEqual(await manager.openTimelapseVideoAsync(9), { status: "empty" });
      assert.isNull(await manager.getTimelapseDaysAsync(9));
    });

    it("finds a day's video for the requested camera, and none for an unknown camera", async () => {
      const findStub = sandbox
        .stub(ImageCapture.prototype, "getTimelapseDayVideoPathAsync")
        .resolves("/videos/2026-01-01.mp4");
      const { manager } = await createManager([cameraSettings]);

      assert.equal(
        await manager.getTimelapseDayVideoPathAsync(1, "2026-01-01"),
        "/videos/2026-01-01.mp4",
      );
      assert.isTrue(findStub.calledOnceWithExactly("2026-01-01"));
      assert.isNull(await manager.getTimelapseDayVideoPathAsync(9, "2026-01-01"));

      findStub.resolves(null);
      assert.isNull(await manager.getTimelapseDayVideoPathAsync(1, "2026-01-02"));
    });
  });
});
