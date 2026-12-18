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
import { TimeExpressionResolver } from "../../automation/conditions/TimeExpressionResolver";
import * as Constants from "@sproot/common/utility/Constants";
import { SDBCameraSettings } from "@sproot/database/SDBCameraSettings";
import {
  getCameraArchiveDirectory,
  getCameraArchivePath,
  getCameraTimelapseDirectory,
} from "../CameraPaths";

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

    // Clean up temp directory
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
    return fs.existsSync(timelapseDir) ? fs.readdirSync(timelapseDir).length : 0;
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
      timelapseEnabled: true,
      timelapseInterval: 5,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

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
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: "12:00",
      timelapseEndTime: "12:10",
    } as SDBCameraSettings);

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
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: "12:00",
      timelapseEndTime: "12:10",
    } as SDBCameraSettings);

    // At 12:01 - should capture
    await clock.tickAsync(1 * 60 * 1000); // 12:01
    await waitForCallCountAsync(addImageSpy, 1);
    assert.equal(addImageSpy.callCount, 1);

    // Update to only allow captures between 12:30 and 12:40
    timelapse.updateSettings({
      name: "testCamera",
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: "12:30",
      timelapseEndTime: "12:40",
    } as SDBCameraSettings);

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
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

    await clock.tickAsync(1 * 60 * 1000);
    await waitForCallCountAsync(addImageSpy, 1);
    assert.equal(addImageSpy.callCount, 1);

    timelapse.updateSettings({
      name: "testCamera",
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: "11:00",
      timelapseEndTime: null,
    } as SDBCameraSettings);

    await clock.tickAsync(1 * 60 * 1000);
    assert.equal(addImageSpy.callCount, 1);

    timelapse.updateSettings({
      name: "testCamera",
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: "12:00",
    } as SDBCameraSettings);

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
      timelapseEnabled: true,
      timelapseInterval: 5,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

    // Advance 5 minutes.
    await clock.tickAsync(5 * 60 * 1000);
    await waitForCallAsync();

    assert.isTrue(
      addImageStub.calledOnceWithExactly(
        "testCamera_2025-05-26-12-05.jpg",
        getCameraTimelapseDirectory(1),
      ),
    );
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
      timelapseEnabled: true,
      timelapseInterval: 2,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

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
    } as SDBCameraSettings);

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
      timelapseEnabled: true,
      timelapseInterval: 5,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

    // Advance 5 minutes - one image
    await clock.tickAsync(5 * 60 * 1000);
    await waitForCallCountAsync(1);
    assert.equal(addImageSpy.callCount, 1);

    // Change to 2 minute interval
    timelapse.updateSettings({
      name: "testCamera",
      timelapseEnabled: true,
      timelapseInterval: 2,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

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
      timelapseEnabled: true,
      timelapseInterval: null,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

    // Advance 10 minutes
    await clock.tickAsync(10 * 60 * 1000);

    assert.equal(addImageSpy.callCount, 0);

    // Update to a valid interval
    timelapse.updateSettings({
      name: "testCamera",
      timelapseEnabled: true,
      timelapseInterval: 2,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

    assert.equal(clock.countTimers(), 1);
    await timelapse["addImage"]();
    assert.equal(addImageSpy.callCount, 1);

    timelapse.updateSettings({
      name: "testCamera",
      timelapseEnabled: true,
      timelapseInterval: null,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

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
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

    await timelapse["addImage"]();

    assert.equal(addImageSpy.callCount, 1);
    assert.include(addImageSpy.firstCall.args[0], "camera1");

    // Update camera name
    timelapse.updateSettings({
      name: "camera2",
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

    await timelapse["addImage"]();

    assert.equal(addImageSpy.callCount, 2);
    assert.include(addImageSpy.secondCall.args[0], "camera2");
  });

  it("should stop all captures when dispose is called", async function () {
    const addImageSpy = sinon.spy(testAddImageFunctionAsync);
    using timelapse = new Timelapse(addImageSpy, logger);

    timelapse.updateSettings({
      name: "testCamera",
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

    // Explicitly dispose the timelapse
    timelapse[Symbol.dispose]();

    // Advance 10 more minutes - no new images
    await clock.tickAsync(10 * 60 * 1000);
    assert.equal(addImageSpy.callCount, 0);
  });

  it("should handle errors from add function gracefully", async function () {
    // Create a add function that throws an error
    const erroringAddFunctionAsync = async (): Promise<void> => {
      throw new Error("Add failed");
    };

    using timelapse = new Timelapse(erroringAddFunctionAsync, logger);
    timelapse.updateSettings({
      name: "testCamera",
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings);

    // This should not throw even though the add function throws
    await clock.tickAsync(1 * 60 * 1000);

    // It should continue scheduling adds even if one fails
    await clock.tickAsync(1 * 60 * 1000);

    // No files should be created since the add function errors
    assert.equal(countFilesInDir(), 0);
  });

  describe("capture spans", function () {
    let telemetry: InMemoryTelemetry;
    const settings = {
      name: "testCamera",
      timelapseEnabled: true,
      timelapseInterval: 1,
      timelapseStartTime: null,
      timelapseEndTime: null,
    } as SDBCameraSettings;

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
      using timelapse = new Timelapse(7, addImageSpy, undefined, logger);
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
      using timelapse = new Timelapse(7, addImageSpy, undefined, logger);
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
      using timelapse = new Timelapse(7, addImageStub, undefined, logger);
      timelapse.updateSettings(settings);

      await clock.tickAsync(60 * 1000);
      await waitForCallCountAsync(addImageStub, 1);

      const [span] = await telemetry.getFinishedSpansAsync(CAMERA_TIMELAPSE_CAPTURE_SPAN);
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
    });
  });

  describe("shouldGenerateTimelapseArchive tests", function () {
    it("should return false when timelapse is not enabled", function () {
      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);

      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: false,
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as SDBCameraSettings);

      assert.isFalse(timelapse.shouldGenerateTimelapseArchive());
    });

    it("should return true at midnight when no time range is specified", function () {
      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);

      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as SDBCameraSettings);

      // Set time to midnight
      clock.restore();
      clock = sinon.useFakeTimers({
        now: new Date(2025, 4, 26, 0, 0), // May 26, 2025, 00:00
        shouldAdvanceTime: true,
      });

      assert.isTrue(timelapse.shouldGenerateTimelapseArchive());

      // Set time to not midnight
      clock.restore();
      clock = sinon.useFakeTimers({
        now: new Date(2025, 4, 26, 12, 30), // May 26, 2025, 12:30
        shouldAdvanceTime: true,
      });

      assert.isFalse(timelapse.shouldGenerateTimelapseArchive());
    });

    it("should return true when current time matches end time", function () {
      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);

      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: "08:00",
        timelapseEndTime: "17:30",
      } as SDBCameraSettings);

      // Set time to match end time
      clock.restore();
      clock = sinon.useFakeTimers({
        now: new Date(2025, 4, 26, 17, 30), // May 26, 2025, 17:30
        shouldAdvanceTime: true,
      });

      assert.isTrue(timelapse.shouldGenerateTimelapseArchive());

      // Set time to not match end time
      clock.restore();
      clock = sinon.useFakeTimers({
        now: new Date(2025, 4, 26, 17, 31), // May 26, 2025, 17:31
        shouldAdvanceTime: true,
      });

      assert.isFalse(timelapse.shouldGenerateTimelapseArchive());
    });

    it("should return false when only one of startTime or endTime is set", function () {
      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);

      // Only startTime set
      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: "08:00",
        timelapseEndTime: null,
      } as SDBCameraSettings);

      assert.isFalse(timelapse.shouldGenerateTimelapseArchive());

      // Only endTime set
      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: "17:30",
      } as SDBCameraSettings);

      assert.isFalse(timelapse.shouldGenerateTimelapseArchive());
    });

    it("should return false when time formats are invalid", function () {
      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);

      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: "8:00", // Invalid format (should be 08:00)
        timelapseEndTime: "17:30",
      } as SDBCameraSettings);

      assert.isFalse(timelapse.shouldGenerateTimelapseArchive());
    });

    it("should honor end offsets for dynamic timelapse windows", function () {
      const resolver = {
        resolveToDate: sinon.stub().returns(new Date(2025, 4, 26, 17, 32, 0)),
      };
      using timelapse = new Timelapse(
        testAddImageFunctionAsync,
        logger,
        undefined,
        undefined,
        resolver as unknown as TimeExpressionResolver,
      );

      clock.restore();
      clock = sinon.useFakeTimers({
        now: new Date(2025, 4, 26, 17, 32, 0),
        shouldAdvanceTime: true,
      });

      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: "sunrise",
        timelapseStartOffsetSeconds: -5 * 60,
        timelapseEndTime: "sunset",
        timelapseEndOffsetSeconds: 2 * 60,
      } as SDBCameraSettings);

      assert.isTrue(timelapse.shouldGenerateTimelapseArchive());
      assert.isTrue(resolver.resolveToDate.calledOnceWithExactly("sunset", sinon.match.date, 120));
    });
  });

  describe("generateTimelapseArchivesAsync tests", function () {
    const archiveDir = () => getCameraArchiveDirectory(1);
    const archivePath = () => getCameraArchivePath(1);
    const timelapseDir = () => getCameraTimelapseDirectory(1);

    it("should not create an archive when shouldGenerateTimelapseArchive returns false", async function () {
      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);
      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: false, // Disabled, so shouldGenerateTimelapseArchive will return false
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as SDBCameraSettings);

      await timelapse.generateTimelapseArchiveAsync(true);
      assert.isFalse(fs.existsSync(archiveDir()));
    });

    it("should bypass shouldGenerateTimelapseArchive check when validateShouldRun is false", async function () {
      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);
      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: false, // Disabled, so shouldGenerateTimelapseArchive will return false
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as SDBCameraSettings);

      await fs.promises.mkdir(timelapseDir(), { recursive: true });
      await fs.promises.writeFile(path.join(timelapseDir(), "testCamera_sample.jpg"), "test image");

      await timelapse.generateTimelapseArchiveAsync(false); // Force archive generation

      assert.isTrue(fs.existsSync(archivePath()));
    });

    it("should create an archive with captured images", async function () {
      // Create test image files
      await fs.promises.mkdir(timelapseDir(), { recursive: true });
      await fs.promises.writeFile(
        path.join(timelapseDir(), "testCamera_2025-05-26-12-00.jpg"),
        "test image 1",
      );
      await fs.promises.writeFile(
        path.join(timelapseDir(), "testCamera_2025-05-26-12-05.jpg"),
        "test image 2",
      );

      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);
      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as SDBCameraSettings);

      await timelapse.generateTimelapseArchiveAsync(false);

      assert.isTrue(fs.existsSync(archivePath()));
      assert.match(path.basename(archivePath()), /^timelapse.tar$/);
    });

    it("should overwrite existing archive file", async function () {
      // Create test image files
      await fs.promises.mkdir(timelapseDir(), { recursive: true });
      await fs.promises.writeFile(
        path.join(timelapseDir(), "testCamera_2025-05-26-12-00.jpg"),
        "test image 1",
      );
      await fs.promises.writeFile(
        path.join(timelapseDir(), "testCamera_2025-05-26-12-05.jpg"),
        "test image 2",
      );

      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);
      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as SDBCameraSettings);

      await timelapse.generateTimelapseArchiveAsync(false);
      await timelapse.generateTimelapseArchiveAsync(false);

      assert.isTrue(fs.existsSync(archivePath()));
      assert.match(path.basename(archivePath()), /^timelapse.tar$/);
    });

    it("should skip archive generation when already in progress", async function () {
      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);
      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as SDBCameraSettings);

      await fs.promises.mkdir(timelapseDir(), { recursive: true });
      await fs.promises.writeFile(path.join(timelapseDir(), "testCamera_sample.jpg"), "test image");

      const readdirSpy = sinon.spy(fs.promises, "readdir");

      const promise1 = timelapse.generateTimelapseArchiveAsync(false);
      const promise2 = timelapse.generateTimelapseArchiveAsync(false);

      await Promise.all([promise1, promise2]);

      // Verify that although the method was called twice, it should have returned early for one of them
      assert.equal(readdirSpy.callCount, 1);

      readdirSpy.restore();
    });

    it("should not create an archive when no images exist", async function () {
      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);
      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as SDBCameraSettings);

      await timelapse.generateTimelapseArchiveAsync(false);

      assert.isFalse(fs.existsSync(archivePath()));
    });

    it("should handle errors during archive creation", async function () {
      using timelapse = new Timelapse(testAddImageFunctionAsync, logger);
      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as SDBCameraSettings);

      await fs.promises.mkdir(timelapseDir(), { recursive: true });
      await fs.promises.writeFile(path.join(timelapseDir(), "testCamera_sample.jpg"), "test image");

      const fsStub = sinon.stub(fs.promises, "readdir").throws(new Error("Simulated write error"));

      await timelapse.generateTimelapseArchiveAsync(false);

      // Should set progress to -1 on error
      assert.equal(timelapse.archiveProgress, -1);

      fsStub.restore();
    });

    it("should track progress during archive creation", async function () {
      this.timeout(10000);

      const testLogger = winston.createLogger({
        transports: [new winston.transports.Console({ silent: true })],
      });

      using timelapse = new Timelapse(testAddImageFunctionAsync, testLogger);
      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as SDBCameraSettings);

      await fs.promises.mkdir(timelapseDir(), { recursive: true });
      for (let i = 0; i < 5; i++) {
        await fs.promises.writeFile(
          path.join(timelapseDir(), `testCamera_img${i}.jpg`),
          `test image ${i}`,
        );
      }

      await timelapse.generateTimelapseArchiveAsync(false);

      assert.equal(timelapse.archiveProgress, 100);
      assert.isTrue(fs.existsSync(archivePath()));
    });
  });

  describe("getLatestTimelapseArchiveAsync", function () {
    let timelapse: Timelapse;

    beforeEach(function () {
      timelapse = new Timelapse(testAddImageFunctionAsync, logger);
      timelapse.updateSettings({
        name: "testCamera",
        timelapseEnabled: true,
        timelapseInterval: 5,
        timelapseStartTime: null,
        timelapseEndTime: null,
      } as SDBCameraSettings);
    });

    it("should return null when archive directory does not exist", async function () {
      const result = await timelapse.getTimelapseArchiveAsync();
      assert.isNull(result);
    });

    it("should return null when archive directory is empty", async function () {
      const result = await timelapse.getTimelapseArchiveAsync();
      assert.isNull(result);
    });

    it("should handle errors gracefully", async function () {
      await fs.promises.mkdir(getCameraArchiveDirectory(1), { recursive: true });
      await fs.promises.writeFile(getCameraArchivePath(1), "archive data");

      const readFileStub = sinon.stub(fs, "createReadStream").throws(new Error("Read error"));
      const result = await timelapse.getTimelapseArchiveAsync();

      assert.isNull(result);
      readFileStub.restore();
    });

    it("should return a stream when the archive exists", async function () {
      await fs.promises.mkdir(getCameraArchiveDirectory(1), { recursive: true });
      await fs.promises.writeFile(getCameraArchivePath(1), "archive data");

      const result = await timelapse.getTimelapseArchiveAsync();

      assert.isNotNull(result);
      result?.destroy();
    });
  });
});
