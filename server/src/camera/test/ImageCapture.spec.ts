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
  getCameraTimelapseDirectory,
} from "../CameraPaths";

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

  describe("runImageRetentionAsync", () => {
    it("should remove old files when they exceed retention days", async () => {
      const oldFile = path.join(tempDir, "old.jpg");
      const recentFile = path.join(tempDir, "recent.jpg");

      await fs.promises.writeFile(oldFile, "old content");
      await fs.promises.writeFile(recentFile, "recent content");

      const now = new Date();
      const oldDate = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000); // 10 days old
      const recentDate = new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000); // 1 day old

      await fs.promises.utimes(oldFile, oldDate, oldDate);
      await fs.promises.utimes(recentFile, recentDate, recentDate);

      await imageCapture.runImageRetentionAsync(10, 5, now, tempDir); // 10MB, 5-day retention

      assert.strictEqual(fs.existsSync(oldFile), false);
      assert.strictEqual(fs.existsSync(recentFile), true);
    });

    it("should remove files when exceeding size limit", async () => {
      const maxSize = 1.5;
      // Create files with 1MB of data each, 1 second apart
      for (let i = 0; i < 3; i++) {
        const filePath = path.join(tempDir, `file${i}.jpg`);
        const buffer = Buffer.alloc(1024 * 1024, i.toString());
        await fs.promises.writeFile(filePath, buffer);

        const fileDate = new Date(Date.now() - (3 - i) * 1000);
        await fs.promises.utimes(filePath, fileDate, fileDate);
      }

      await imageCapture.runImageRetentionAsync(maxSize, 30, new Date(), tempDir); // 1.5MB, 30-day retention

      assert.strictEqual(fs.existsSync(path.join(tempDir, "file0.jpg")), false);
      assert.strictEqual(fs.existsSync(path.join(tempDir, "file1.jpg")), false);
      assert.strictEqual(fs.existsSync(path.join(tempDir, "file2.jpg")), true);

      // Check that size is under the limit
      const files = fs.readdirSync(tempDir);
      const totalSize = files.reduce((acc, file) => {
        const stats = fs.statSync(path.join(tempDir, file));
        return acc + stats.size;
      }, 0);
      assert.strictEqual(totalSize / (1024 * 1024) <= maxSize, true);
    });

    it("should not delete files when within limits", async () => {
      const file1 = path.join(tempDir, "file1.jpg");
      const file2 = path.join(tempDir, "file2.jpg");

      await fs.promises.writeFile(file1, "content 1");
      await fs.promises.writeFile(file2, "content 2");

      await imageCapture.runImageRetentionAsync(100, 100, new Date(), tempDir); // 100MB, 100-day retention

      assert.strictEqual(fs.existsSync(file1), true);
      assert.strictEqual(fs.existsSync(file2), true);
    });

    it("lists the directory once however many images it removes", async () => {
      const old = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      for (let i = 0; i < 5; i++) {
        const filePath = path.join(tempDir, `file${i}.jpg`);
        await fs.promises.writeFile(filePath, "content");
        await fs.promises.utimes(filePath, old, old);
      }
      const readdir = sinon.spy(fs.promises, "readdir");

      try {
        await imageCapture.runImageRetentionAsync(100, 5, new Date(), tempDir);
        assert.strictEqual(readdir.callCount, 1);
      } finally {
        readdir.restore();
      }
      assert.deepStrictEqual(fs.readdirSync(tempDir), []);
    });

    it("skips an image it cannot delete, removes the rest and runs again", async () => {
      const old = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      const stuck = path.join(tempDir, "a.jpg");
      const removable = path.join(tempDir, "b.jpg");
      for (const filePath of [stuck, removable]) {
        await fs.promises.writeFile(filePath, "content");
        await fs.promises.utimes(filePath, old, old);
      }
      const rm = sinon.stub(fs.promises, "rm").callThrough();
      rm.withArgs(stuck).rejects(new Error("EBUSY"));

      try {
        await imageCapture.runImageRetentionAsync(100, 5, new Date(), tempDir);
      } finally {
        rm.restore();
      }
      assert.deepStrictEqual(fs.readdirSync(tempDir), ["a.jpg"]);
      assert.strictEqual(imageCapture.getTimelapseImageCount(), 1);

      await imageCapture.runImageRetentionAsync(100, 5, new Date(), tempDir);
      assert.deepStrictEqual(fs.readdirSync(tempDir), []);
    });
  });

  describe("timelapse images", () => {
    const addImageAsync = async (name: string, contents: string) => {
      const directory = getCameraTimelapseDirectory(1);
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
        for (let i = 0; i < 100 && clock.countTimers() === 0; i++) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      };

      try {
        capture.updateTimelapseSettings({
          id: 2,
          name: "cam",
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
      const archive = await imageCapture.openTimelapseArchiveAsync();
      assert.ok(archive.status === "ready");

      assert.strictEqual(await imageCapture.clearAllImagesAsync(), false);
      await imageCapture.runImageRetentionAsync(0, 1);
      assert.strictEqual(fs.readdirSync(getCameraTimelapseDirectory(1)).length, 1);

      await buffer(archive.stream);
      await imageCapture.runImageRetentionAsync(0, 1);
      assert.strictEqual(fs.readdirSync(getCameraTimelapseDirectory(1)).length, 0);
    });

    it("does not open an archive while retention is removing images", async () => {
      await addImageAsync("a.jpg", "1234");

      const retention = imageCapture.runImageRetentionAsync(100, 1);
      assert.deepStrictEqual(await imageCapture.openTimelapseArchiveAsync(), { status: "busy" });
      await retention;
    });
  });
});
