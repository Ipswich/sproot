import fs from "fs";
import path from "path";
import os from "os";
import winston from "winston";
import sinon from "sinon";
import { assert } from "chai";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import Timelapse from "../Timelapse";
import { CAMERA_TIMELAPSE_CAPTURE_SPAN } from "../../telemetry/Spans";
import { InMemoryTelemetry } from "../../telemetry/test/InMemoryTelemetry";
import * as Constants from "@sproot/common/utility/Constants";
import { CameraConfiguration } from "../CameraConfiguration";
import { getCameraTimelapseDayDirectory, getCameraTimelapseDirectory } from "../CameraPaths";

describe("Timelapse.ts tests", function () {
  const logger = winston.createLogger({
    transports: [new winston.transports.Console({ silent: true })],
  });

  let tempDir: string;
  let originalImageDir: string;
  let clock: sinon.SinonFakeTimers;

  const testAddImageFunctionAsync = async (fileName: string, directory: string): Promise<void> => {
    fs.writeFileSync(path.join(directory, fileName), "");
  };

  before(function () {
    originalImageDir = Constants.IMAGE_DIRECTORY;
  });

  beforeEach(function () {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "timelapse-test-"));
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", {
      value: tempDir,
      configurable: true,
    });

    clock = sinon.useFakeTimers({
      now: new Date(2025, 4, 26, 12, 0), // May 26, 2025, 12:00
      shouldAdvanceTime: true,
    });
  });

  afterEach(function () {
    clock.restore();

    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  after(function () {
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", {
      value: originalImageDir,
      configurable: true,
    });
  });

  function countFilesInDir(): number {
    const timelapseDir = getCameraTimelapseDirectory(1);
    if (!fs.existsSync(timelapseDir)) {
      return 0;
    }
    return fs
      .readdirSync(timelapseDir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile()).length;
  }

  async function waitForCallCountAsync(
    spy: { callCount: number },
    expectedCount: number,
  ): Promise<void> {
    for (let attempt = 0; attempt < 20; attempt++) {
      if (spy.callCount >= expectedCount) {
        return;
      }

      await new Promise((resolve) => setImmediate(resolve));
    }

    assert.fail(`Timed out waiting for call count ${expectedCount}; got ${spy.callCount}`);
  }

  it("should capture images at specified intervals when enabled", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    using timelapse = new Timelapse(addImageSpy, logger);

    // Enable capturing every 5 minutes
    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 5,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    assert.equal(addImageSpy.callCount, 0);

    // Advance 5 minutes - first capture
    await clock.tickAsync(5 * 60 * 1000);
    await waitForCallCountAsync(addImageSpy, 1);
    assert.equal(addImageSpy.callCount, 1);

    // Advance 5 more minutes - second capture
    await clock.tickAsync(5 * 60 * 1000);
    await waitForCallCountAsync(addImageSpy, 2);
    assert.equal(addImageSpy.callCount, 2);
  });

  it("should only capture images during specified time range", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    using timelapse = new Timelapse(addImageSpy, logger);

    // Set timelapse to run every 1 minute, but only between 12:00 and 12:10
    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: "12:00",
      timelapseEndTime: "12:10",
    } as CameraConfiguration);

    // At 12:01 - should capture (within range)
    await clock.tickAsync(1 * 60 * 1000); // 12:01
    await waitForCallCountAsync(addImageSpy, 1);
    assert.equal(addImageSpy.callCount, 1);

    // At 12:09 - should still capture (within range)
    await clock.tickAsync(8 * 60 * 1000); // 12:09
    await waitForCallCountAsync(addImageSpy, 2);
    assert.equal(addImageSpy.callCount, 2);

    // At 12:11 - should NOT capture (outside range)
    await clock.tickAsync(2 * 60 * 1000); // 12:10
    assert.equal(addImageSpy.callCount, 2);
  });

  it("should respect updated time range settings", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    using timelapse = new Timelapse(addImageSpy, logger);

    // Initially allow captures between 12:00 and 12:10
    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: "12:00",
      timelapseEndTime: "12:10",
    } as CameraConfiguration);

    // At 12:01 - should capture
    await clock.tickAsync(1 * 60 * 1000); // 12:01
    await waitForCallCountAsync(addImageSpy, 1);
    assert.equal(addImageSpy.callCount, 1);

    // Update to only allow captures between 12:30 and 12:40
    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: "12:30",
      timelapseEndTime: "12:40",
    } as CameraConfiguration);

    // At 12:02 - should NOT capture (outside new range)
    await clock.tickAsync(1 * 60 * 1000); // 12:02
    assert.equal(addImageSpy.callCount, 1);

    // Move to 12:30 - should capture (within new range)
    await clock.tickAsync(28 * 60 * 1000); // 12:30
    await waitForCallCountAsync(addImageSpy, 2);
    assert.equal(addImageSpy.callCount, 2);
  });

  it("should capture images when neither time range is specified", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    using timelapse = new Timelapse(addImageSpy, logger);

    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    await clock.tickAsync(1 * 60 * 1000);
    await waitForCallCountAsync(addImageSpy, 1);
    assert.equal(addImageSpy.callCount, 1);

    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: "11:00",
      timelapseEndTime: null,
    } as CameraConfiguration);

    await clock.tickAsync(1 * 60 * 1000);
    assert.equal(addImageSpy.callCount, 1);

    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: "12:00",
    } as CameraConfiguration);

    await clock.tickAsync(1 * 60 * 1000);
    assert.equal(addImageSpy.callCount, 1);
  });

  it("should create filenames with correct format", async function () {
    const addImageStub = sinon.stub().resolves();
    const waitForCallAsync = async () => {
      for (let attempt = 0; attempt < 20; attempt++) {
        if (addImageStub.called) {
          return;
        }

        await new Promise((resolve) => setImmediate(resolve));
      }

      assert.fail("Timed out waiting for addImage to be called");
    };
    using timelapse = new Timelapse(addImageStub, logger);

    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 5,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    // Advance 5 minutes.
    await clock.tickAsync(5 * 60 * 1000);
    await waitForCallAsync();

    assert.isTrue(
      addImageStub.calledOnceWithExactly(
        "testCamera_2025-05-26-12-05.jpg",
        getCameraTimelapseDayDirectory(1, "2025-05-26"),
      ),
    );
  });

  it("should store images from an overnight window under the date it started", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    using timelapse = new Timelapse(addImageSpy, logger);
    clock.setSystemTime(new Date(2025, 4, 26, 22, 30));
    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 60,
      timelapseStartTime: "21:00",
      timelapseEndTime: "09:00",
    } as CameraConfiguration);

    for (let capture = 1; capture <= 2; capture++) {
      await clock.tickAsync(60 * 60 * 1000);
      await waitForCallCountAsync(addImageSpy, capture);
      await new Promise((resolve) => setImmediate(resolve));
    }

    const night = getCameraTimelapseDayDirectory(1, "2025-05-26");
    assert.deepEqual(addImageSpy.args, [
      ["testCamera_2025-05-26-23-30.jpg", night],
      ["testCamera_2025-05-27-00-30.jpg", night],
    ]);
  });

  it("should not capture while the camera is disabled", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    using timelapse = new Timelapse(addImageSpy, logger);
    const settings = {
      name: "testCamera",
      enabled: false,
      timelapseEnabled: true,
      timelapseInterval: 5,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration;
    timelapse.updateSettings(settings);
    await clock.tickAsync(30 * 60 * 1000);
    assert.equal(addImageSpy.callCount, 0);

    timelapse.updateSettings({ ...settings, enabled: true });
    await clock.tickAsync(5 * 60 * 1000);
    await waitForCallCountAsync(addImageSpy, 1);
    await new Promise((resolve) => setImmediate(resolve));

    timelapse.updateSettings(settings);
    await clock.tickAsync(30 * 60 * 1000);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(addImageSpy.callCount, 1);
  });

  it("should report the day being captured, by the date its window started", function () {
    using timelapse = new Timelapse(testAddImageFunctionAsync, logger);
    const settings = {
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 60,
      timelapseStartTime: "21:00",
      timelapseEndTime: "09:00",
    } as CameraConfiguration;
    timelapse.updateSettings(settings);

    assert.equal(timelapse.getOpenDay(new Date(2025, 4, 26, 21, 0)), "2025-05-26");
    assert.equal(timelapse.getOpenDay(new Date(2025, 4, 27, 8, 59)), "2025-05-26");
    assert.isNull(timelapse.getOpenDay(new Date(2025, 4, 27, 9, 1)));

    timelapse.updateSettings({ ...settings, timelapseStartTime: null, timelapseEndTime: null });
    assert.equal(timelapse.getOpenDay(new Date(2025, 4, 27, 9, 1)), "2025-05-27");

    timelapse.updateSettings({ ...settings, timelapseEnabled: false });
    assert.isNull(timelapse.getOpenDay(new Date(2025, 4, 26, 22, 0)));

    timelapse.updateSettings({ ...settings, enabled: false });
    assert.isNull(timelapse.getOpenDay(new Date(2025, 4, 26, 22, 0)));
  });

  it("should stop capturing when disabled", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    const waitForCallCountAsync = async (expectedCount: number) => {
      for (let attempt = 0; attempt < 20; attempt++) {
        if (addImageSpy.callCount >= expectedCount) {
          return;
        }

        await new Promise((resolve) => setImmediate(resolve));
      }

      assert.fail(
        `Timed out waiting for addImage call count ${expectedCount}; got ${addImageSpy.callCount}`,
      );
    };
    using timelapse = new Timelapse(addImageSpy, logger);

    // Start capturing
    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 2,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    // Advance 2 minutes - one image
    await clock.tickAsync(2 * 60 * 1000);
    await waitForCallCountAsync(1);
    assert.equal(addImageSpy.callCount, 1);

    // Disable capturing
    timelapse.updateSettings({
      name: "testCamera",
      timelapseEnabled: false,
      timelapseInterval: 2,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    // Advance 10 more minutes - no new images
    await clock.tickAsync(10 * 60 * 1000);
    assert.equal(addImageSpy.callCount, 1);
  });

  it("should update interval when settings change", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    const waitForCallCountAsync = async (expectedCount: number) => {
      for (let attempt = 0; attempt < 20; attempt++) {
        if (addImageSpy.callCount >= expectedCount) {
          return;
        }

        await new Promise((resolve) => setImmediate(resolve));
      }

      assert.fail(
        `Timed out waiting for addImage call count ${expectedCount}; got ${addImageSpy.callCount}`,
      );
    };
    using timelapse = new Timelapse(addImageSpy, logger);

    // Start with 5 minute interval
    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 5,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    // Advance 5 minutes - one image
    await clock.tickAsync(5 * 60 * 1000);
    await waitForCallCountAsync(1);
    assert.equal(addImageSpy.callCount, 1);

    // Change to 2 minute interval
    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 2,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    // Advance 2 minutes - second image
    await clock.tickAsync(2 * 60 * 1000);
    await waitForCallCountAsync(2);
    assert.equal(addImageSpy.callCount, 2);

    // Advance 2 more minutes - third image
    await clock.tickAsync(2 * 60 * 1000);
    await waitForCallCountAsync(3);
    assert.equal(addImageSpy.callCount, 3);
  });

  it("should not capture images when intervalMinutes is null", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    using timelapse = new Timelapse(addImageSpy, logger);

    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: null,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    // Advance 10 minutes
    await clock.tickAsync(10 * 60 * 1000);

    assert.equal(addImageSpy.callCount, 0);

    // Update to a valid interval
    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 2,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    assert.equal(clock.countTimers(), 1);
    await timelapse["addImage"]();
    assert.equal(addImageSpy.callCount, 1);

    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: null,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    // Advance 10 more minutes - no new captures
    await clock.tickAsync(10 * 60 * 1000);
    assert.equal(addImageSpy.callCount, 1);
  });

  it("should use updated camera name for new captures", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    using timelapse = new Timelapse(addImageSpy, logger);

    // Start with first camera name
    timelapse.updateSettings({
      name: "camera1",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    await timelapse["addImage"]();

    assert.equal(addImageSpy.callCount, 1);
    assert.include(addImageSpy.firstCall.args[0], "camera1");

    // Update camera name
    timelapse.updateSettings({
      name: "camera2",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    await timelapse["addImage"]();

    assert.equal(addImageSpy.callCount, 2);
    assert.include(addImageSpy.secondCall.args[0], "camera2");
  });

  it("should stop all captures when dispose is called", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    using timelapse = new Timelapse(addImageSpy, logger);

    timelapse.updateSettings({
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration);

    // Explicitly dispose the timelapse
    timelapse[Symbol.dispose]();

    // Advance 10 more minutes - no new images
    await clock.tickAsync(10 * 60 * 1000);
    assert.equal(addImageSpy.callCount, 0);
  });

  it("should keep capturing after a capture fails", async function () {
    const addImageStub = sinon.stub().rejects(new Error("Add failed"));
    const unhandledRejection = sinon.stub();
    process.on("unhandledRejection", unhandledRejection);

    try {
      using timelapse = new Timelapse(addImageStub, logger);
      timelapse.updateSettings({
        name: "testCamera",
        enabled: true,
        timelapseEnabled: true,
        timelapseInterval: 1,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as CameraConfiguration);

      await clock.tickAsync(1 * 60 * 1000);
      await waitForCallCountAsync(addImageStub, 1);

      await clock.tickAsync(1 * 60 * 1000);
      await waitForCallCountAsync(addImageStub, 2);
      await new Promise((resolve) => setImmediate(resolve));

      assert.isTrue(unhandledRejection.notCalled);
      assert.equal(countFilesInDir(), 0);
    } finally {
      process.off("unhandledRejection", unhandledRejection);
    }
  });

  describe("capture spans", function () {
    let telemetry: InMemoryTelemetry;
    const settings = {
      name: "testCamera",
      enabled: true,
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as CameraConfiguration;

    beforeEach(function () {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
    });

    afterEach(async function () {
      await telemetry.unregisterAsync();
    });

    it("records each capture as the root span of its own trace, with the camera id", async function () {
      const activeSpanIds: (string | undefined)[] = [];
      const addImageSpy = sinon.spy(async (fileName: string, directory: string) => {
        activeSpanIds.push(trace.getActiveSpan()?.spanContext().spanId);
        await testAddImageFunctionAsync(fileName, directory);
      });
      using timelapse = new Timelapse(7, addImageSpy, logger);
      timelapse.updateSettings(settings);

      await clock.tickAsync(60 * 1000);
      await waitForCallCountAsync(addImageSpy, 1);
      await clock.tickAsync(60 * 1000);
      await waitForCallCountAsync(addImageSpy, 2);

      const spans = await telemetry.getFinishedSpansAsync(CAMERA_TIMELAPSE_CAPTURE_SPAN);
      assert.lengthOf(spans, 2);
      assert.notEqual(spans[0]!.spanContext().traceId, spans[1]!.spanContext().traceId);
      for (const span of spans) {
        assert.isUndefined(span.parentSpanContext);
        assert.equal(span.attributes["sproot.camera.id"], 7);
      }
      assert.deepEqual(
        activeSpanIds,
        spans.map((span) => span.spanContext().spanId),
      );
    });

    it("does not join the trace that was active when it was configured", async function () {
      const addImageSpy = sinon.spy(testAddImageFunctionAsync);
      using timelapse = new Timelapse(7, addImageSpy, logger);
      const tracer = trace.getTracer("test");
      tracer.startActiveSpan("request", (requestSpan) => {
        timelapse.updateSettings(settings);
        requestSpan.end();
      });

      await clock.tickAsync(60 * 1000);
      await waitForCallCountAsync(addImageSpy, 1);

      const [span] = await telemetry.getFinishedSpansAsync(CAMERA_TIMELAPSE_CAPTURE_SPAN);
      const [requestSpan] = await telemetry.getFinishedSpansAsync("request");
      assert.isUndefined(span!.parentSpanContext);
      assert.notEqual(span!.spanContext().traceId, requestSpan!.spanContext().traceId);
    });

    it("marks the span failed when the capture fails", async function () {
      const addImageStub = sinon.stub().rejects(new Error("Add failed"));
      using timelapse = new Timelapse(7, addImageStub, logger);
      timelapse.updateSettings(settings);

      await clock.tickAsync(60 * 1000);
      await waitForCallCountAsync(addImageStub, 1);

      const [span] = await telemetry.getFinishedSpansAsync(CAMERA_TIMELAPSE_CAPTURE_SPAN);
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
    });
  });
});
