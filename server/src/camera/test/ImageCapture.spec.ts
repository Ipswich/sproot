import assert from "assert";
import sinon from "sinon";
import fs from "fs";
import path from "path";
import ImageCapture from "../ImageCapture";
import * as Constants from "@sproot/common/utility/Constants";
import winston from "winston";
import os from "os";
import { buffer } from "stream/consumers";
import { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import {
  getCameraImageDirectory,
  getCameraLatestImagePath,
  getCameraTimelapseDayDirectory,
  getCameraTimelapseDirectory,
  getCameraVideoDirectory,
} from "../CameraPaths";
import { CAMERA_IMAGE_CAPTURES_METRIC } from "../../telemetry/Metrics";
import { InMemoryTelemetry } from "../../telemetry/test/InMemoryTelemetry";

describe("ImageCapture.ts tests", () => {
  let imageCapture: ImageCapture;
  let tempDir: string;
  let originalImageDir: string;
  let fetchStub: sinon.SinonStub;
  let mockLogger: winston.Logger;

  before(() => {
    mockLogger = {
      info: sinon.spy(),
      error: sinon.spy(),
      debug: sinon.spy(),
      warn: sinon.spy(),
    } as unknown as winston.Logger;
    fetchStub = sinon.stub(global, "fetch");

    // Create temp directory for tests
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "image-capture-test-"));

    // Store and override the IMAGE_DIRECTORY constant
    originalImageDir = Constants.IMAGE_DIRECTORY;
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", { value: tempDir, configurable: true });

    imageCapture = new ImageCapture(mockLogger);
  });

  beforeEach(() => {
    // Reset spies and stubs
    (mockLogger.info as sinon.SinonSpy).resetHistory();
    (mockLogger.error as sinon.SinonSpy).resetHistory();
    (mockLogger.debug as sinon.SinonSpy).resetHistory();
    fetchStub.reset();

    // Ensure directory exists and is empty
    fs.mkdirSync(tempDir, { recursive: true });
    const files = fs.readdirSync(tempDir, { withFileTypes: true });
    for (const file of files) {
      fs.rmSync(path.join(tempDir, file.name), { recursive: true, force: true });
    }
  });

  after(async () => {
    // Restore original IMAGE_DIRECTORY
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", {
      value: originalImageDir,
      configurable: true,
    });

    // Restore stubs
    fetchStub.restore();

    // Clean up temp directory
    await fs.promises.rm(tempDir, { recursive: true, force: true });
  });

  describe("captureImageAsync", () => {
    it("should save an image when fetch is successful", async () => {
      const imageBuffer = Buffer.from("test image data");
      const mockBody = new ReadableStream({
        start(controller) {
          controller.enqueue(imageBuffer);
          controller.close();
        },
      });
      fetchStub.resolves({ ok: true, status: 200, body: mockBody });

      await imageCapture.captureImageAsync("test.jpg", "http://camera.url", {});
      const savedFilePath = path.join(getCameraImageDirectory(1), "test.jpg");

      assert.strictEqual(fs.existsSync(savedFilePath), true);
      assert.strictEqual((mockLogger.info as sinon.SinonSpy).calledOnce, true);
      assert.ok((mockLogger.info as sinon.SinonSpy).firstCall.args[0].includes("Image captured"));
    });

    it("should not save an image that arrives after the camera is disposed", async () => {
      fetchStub.callsFake(async () => {
        imageCapture[Symbol.dispose]();
        return new Response("late image");
      });

      const saved = await imageCapture.captureImageAsync("test.jpg", "http://camera.url", {});

      assert.strictEqual(saved, false);

      assert.strictEqual(fs.existsSync(getCameraImageDirectory(1)), false);
    });

    it("should handle fetch errors gracefully", async () => {
      const savedFilePath = path.join(tempDir, "test.jpg");
      fetchStub.rejects(new Error("Network error"));

      await imageCapture.captureImageAsync("test.jpg", "http://camera.url", {});

      assert.strictEqual(fs.existsSync(savedFilePath), false);
      assert.strictEqual((mockLogger.error as sinon.SinonSpy).calledOnce, true);
      assert.ok(
        (mockLogger.error as sinon.SinonSpy).calledWith("Image capture failed", {
          "sproot.camera.image.path": path.join(tempDir, "1", "test.jpg"),
          err: sinon.match.has("message", "Network error"),
        }),
      );
    });

    it("should handle unsuccessful responses", async () => {
      const savedFilePath = path.join(tempDir, "test.jpg");
      fetchStub.resolves({ ok: false, status: 404, body: null });

      await imageCapture.captureImageAsync("test.jpg", "http://camera.url", {});

      assert.strictEqual(fs.existsSync(savedFilePath), false);
      assert.strictEqual((mockLogger.error as sinon.SinonSpy).calledOnce, true);
      assert.deepEqual((mockLogger.error as sinon.SinonSpy).firstCall.args, [
        "Image capture was unsuccessful",
        {
          "sproot.camera.upstream.status_code": 404,
          "sproot.camera.image.path": path.join(tempDir, "1", "test.jpg"),
        },
      ]);
    });
  });

  describe("capture telemetry", () => {
    let telemetry: InMemoryTelemetry;
    let capture: ImageCapture;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
      capture = new ImageCapture(mockLogger);
    });

    afterEach(async () => {
      capture[Symbol.dispose]();
      await telemetry.unregisterAsync();
    });

    it("counts captures by outcome", async () => {
      fetchStub.onCall(0).resolves(new Response("image"));
      fetchStub.onCall(1).resolves(new Response("no such image", { status: 404 }));
      fetchStub.onCall(2).rejects(new Error("Network error"));

      for (let i = 0; i < 3; i++) {
        await capture.captureImageAsync("test.jpg", "http://camera.url", {});
      }

      assert.deepStrictEqual(
        await telemetry.getSumValuesAsync(CAMERA_IMAGE_CAPTURES_METRIC, "sproot.outcome"),
        { success: 1, failure: 2 },
      );
      const [point] = await telemetry.getDataPointsAsync(CAMERA_IMAGE_CAPTURES_METRIC);
      assert.strictEqual(point!.attributes["sproot.camera.id"], 1);
    });

    it("does not count an image that arrives after the camera is disposed", async () => {
      fetchStub.callsFake(async () => {
        capture[Symbol.dispose]();
        return new Response("late image");
      });

      await capture.captureImageAsync("test.jpg", "http://camera.url", {});

      assert.deepStrictEqual(await telemetry.getDataPointsAsync(CAMERA_IMAGE_CAPTURES_METRIC), []);
    });
  });

  describe("getLatestImageAsync", () => {
    it("should return the saved latest image", async () => {
      const latestImage = Buffer.from("latest image");
      await fs.promises.mkdir(getCameraImageDirectory(1), { recursive: true });
      await fs.promises.writeFile(getCameraLatestImagePath(1), latestImage);

      const result = await imageCapture.getLatestImageAsync();

      assert.notStrictEqual(result, null);
      assert.strictEqual(result!.toString(), latestImage.toString());
    });

    it("should return null when no images exist", async () => {
      const result = await imageCapture.getLatestImageAsync();
      assert.strictEqual(result, null);
    });
  });

  describe("timelapse images", () => {
    const addImageAsync = async (name: string, contents: string) => {
      const directory = getCameraTimelapseDayDirectory(1, "2026-03-01");
      await fs.promises.mkdir(directory, { recursive: true });
      await fs.promises.writeFile(path.join(directory, name), contents);
    };

    it("counts the images on disk at startup and after they are cleared", async () => {
      await addImageAsync("a.jpg", "1234");
      await addImageAsync("b.jpg", "123456");

      await imageCapture.initializeAsync();
      assert.strictEqual(imageCapture.getTimelapseImageCount(), 2);
      assert.strictEqual(imageCapture.getTimelapseImageBytes(), 10);

      assert.strictEqual(await imageCapture.clearAllImagesAsync(), true);
      assert.strictEqual(imageCapture.getTimelapseImageCount(), 0);
      assert.strictEqual(imageCapture.getTimelapseImageBytes(), 0);
    });

    it("counts each captured image, but not a failed capture", async () => {
      const clock = sinon.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      let shouldFail = false;
      const capture = new ImageCapture(
        2,
        async (name, directory) => {
          if (!shouldFail) {
            await fs.promises.writeFile(path.join(directory, name), "1234");
          }
        },
        mockLogger,
      );
      const waitForCaptureAsync = async () => {
        await clock.tickAsync(60 * 1000);
        await new Promise((resolve) => setImmediate(resolve));
        const deadline = performance.now() + 1500;
        while (clock.countTimers() === 0 && performance.now() < deadline) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      };

      try {
        capture.updateTimelapseSettings({
          id: 2,
          name: "cam",
          enabled: true,
          timelapseEnabled: true,
          timelapseInterval: 1,
          timelapseStartTime: null,
          timelapseEndTime: null,
        } as SDBCameraSettings);
        await waitForCaptureAsync();
        assert.strictEqual(capture.getTimelapseImageCount(), 1);
        assert.strictEqual(capture.getTimelapseImageBytes(), 4);

        await fs.promises.rm(getCameraTimelapseDirectory(2), { recursive: true });
        shouldFail = true;
        await waitForCaptureAsync();
        assert.strictEqual(capture.getTimelapseImageCount(), 1);
      } finally {
        capture[Symbol.dispose]();
        clock.restore();
      }
    });

    it("keeps every image while an archive is being downloaded", async () => {
      await addImageAsync("a.jpg", "1234");
      await imageCapture.initializeAsync();
      const archive = await imageCapture.openTimelapseArchiveAsync();
      assert.ok(archive.status === "ready");

      assert.strictEqual(await imageCapture.clearAllImagesAsync(), false);
      await imageCapture.runImageRetentionAsync(0, 1);
      assert.strictEqual(imageCapture.getTimelapseImageCount(), 1);

      await buffer(archive.stream);
      await imageCapture.runImageRetentionAsync(0, 1);
      assert.strictEqual(imageCapture.getTimelapseImageCount(), 0);
    });

    it("does not limit the size or age when the limits are not set", async () => {
      await addImageAsync("a.jpg", "1234");

      await imageCapture.runImageRetentionAsync(null, null, new Date(2100, 0, 1));

      assert.strictEqual(imageCapture.getTimelapseImageCount(), 1);
    });

    it("does not open an archive or clear images while retention is removing them", async () => {
      await addImageAsync("a.jpg", "1234");

      const retention = imageCapture.runImageRetentionAsync(100, 1);
      assert.deepStrictEqual(await imageCapture.openTimelapseArchiveAsync(), { status: "busy" });
      assert.strictEqual(await imageCapture.clearAllImagesAsync(), false);
      await retention;
    });

    it("does not open an archive or video while images are being cleared", async () => {
      await addImageAsync("a.jpg", "1234");

      const clear = imageCapture.clearAllImagesAsync();
      assert.deepStrictEqual(await imageCapture.openTimelapseArchiveAsync(), { status: "busy" });
      assert.deepStrictEqual(await imageCapture.openTimelapseVideoAsync(), { status: "busy" });
      assert.strictEqual(await clear, true);

      assert.deepStrictEqual(await imageCapture.openTimelapseArchiveAsync(), { status: "empty" });
    });

    it("finds a day's finished video, but not while the day still gets images", async () => {
      const day = "2026-03-01";
      await addImageAsync("a.jpg", "1234");
      const video = path.resolve(getCameraVideoDirectory(1), `${day}.mp4`);
      await fs.promises.mkdir(path.dirname(video), { recursive: true });
      await fs.promises.writeFile(video, "video");
      const { mtime } = await fs.promises.stat(getCameraTimelapseDayDirectory(1, day));
      await fs.promises.utimes(video, mtime, mtime);

      assert.strictEqual(await imageCapture.getTimelapseDayVideoPathAsync(day), video);

      const openDay = sinon.stub(imageCapture, "getOpenTimelapseDay").returns(day);
      try {
        assert.strictEqual(await imageCapture.getTimelapseDayVideoPathAsync(day), null);
      } finally {
        openDay.restore();
      }
    });

    it("can clear images again after clearing fails", async () => {
      await addImageAsync("a.jpg", "1234");
      const readdir = sinon.stub(fs.promises, "readdir").rejects(new Error("disk error"));
      try {
        await assert.rejects(imageCapture.clearAllImagesAsync(), /disk error/);
      } finally {
        readdir.restore();
      }

      assert.strictEqual(await imageCapture.clearAllImagesAsync(), true);
    });
  });
});
