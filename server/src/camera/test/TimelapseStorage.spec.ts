import { assert } from "chai";
import fs from "fs";
import os from "os";
import path from "path";
import sinon from "sinon";
import winston from "winston";
import * as Constants from "@sproot/common/utility/Constants";
import TimelapseStorage from "../TimelapseStorage";
import { getCameraTimelapseDirectory } from "../CameraPaths";

describe("TimelapseStorage.ts tests", function () {
  const originalImageDirectory = Constants.IMAGE_DIRECTORY;
  const mebibyte = 1024 * 1024;
  let tempDir: string;
  let root: string;
  let logger: winston.Logger;
  let storage: TimelapseStorage;

  beforeEach(function () {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "timelapse-storage-test-"));
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", { value: tempDir, configurable: true });
    root = getCameraTimelapseDirectory(1);
    logger = winston.createLogger({ silent: true });
    storage = new TimelapseStorage(1, logger);
  });

  afterEach(function () {
    sinon.restore();
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", {
      value: originalImageDirectory,
      configurable: true,
    });
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  /** Writes an image at a path relative to the timelapse directory. */
  function addImage(name: string, modified: Date = new Date(), bytes: number = 4): void {
    const imagePath = path.join(root, name);
    fs.mkdirSync(path.dirname(imagePath), { recursive: true });
    fs.writeFileSync(imagePath, Buffer.alloc(bytes));
    fs.utimesSync(imagePath, modified, modified);
  }

  /** Every file and empty directory, relative to the timelapse directory. */
  function listStored(): string[] {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .flatMap((entry) => {
        const files = entry.isDirectory() ? fs.readdirSync(path.join(root, entry.name)) : [];
        return files.length > 0 ? files.map((file) => `${entry.name}/${file}`) : [entry.name];
      })
      .sort();
  }

  describe("getDaysWithImagesAsync", function () {
    it("leaves out a day that is removed while the days are read", async function () {
      addImage("2026-03-01/a.jpg");
      addImage("2026-03-02/a.jpg");
      sinon.stub(storage, "getDayNamesAsync").callsFake(async () => {
        fs.rmSync(path.join(root, "2026-03-01"), { recursive: true });
        return ["2026-03-01", "2026-03-02"];
      });

      assert.deepEqual(await storage.getDaysWithImagesAsync(), ["2026-03-02"]);
    });

    it("fails when a day cannot be read for another reason", async function () {
      addImage("2026-03-01");
      sinon.stub(storage, "getDayNamesAsync").resolves(["2026-03-01"]);

      const error = await storage.getDaysWithImagesAsync().catch((e: Error) => e);

      assert.instanceOf(error, Error);
    });
  });

  describe("initializeAsync", function () {
    it("does nothing before the first image", async function () {
      await storage.initializeAsync();

      assert.deepEqual(await storage.getDayNamesAsync(), []);
      assert.equal(storage.imageCount, 0);
    });

    it("moves images from a single directory into days, keeping their modified time", async function () {
      const modified = new Date(2026, 2, 9, 12);
      addImage("back-shelf_2026-03-01-23-55.jpg", modified);
      addImage("back-shelf_2026-03-02-00-05.jpg", modified);
      addImage("undated.jpg", modified);
      addImage("2026-03-02/back-shelf_2026-03-02-08-00.jpg", modified);
      addImage("notes.txt");

      await storage.initializeAsync();

      assert.deepEqual(listStored(), [
        "2026-03-01/back-shelf_2026-03-01-23-55.jpg",
        "2026-03-02/back-shelf_2026-03-02-00-05.jpg",
        "2026-03-02/back-shelf_2026-03-02-08-00.jpg",
        "2026-03-09/undated.jpg",
        "notes.txt",
      ]);
      const moved = fs.statSync(path.join(root, "2026-03-01/back-shelf_2026-03-01-23-55.jpg"));
      assert.equal(moved.mtimeMs, modified.getTime());
      assert.equal(storage.imageCount, 4);
      assert.equal(storage.imageBytes, 16);
    });

    it("moves the other images when one cannot be moved, and retries it next time", async function () {
      addImage("cam_2026-03-01-08-00.jpg");
      addImage("cam_2026-03-01-08-05.jpg");
      const rename = sinon.stub(fs.promises, "rename").callThrough();
      rename.withArgs(path.join(root, "cam_2026-03-01-08-00.jpg")).rejects(new Error("EIO"));

      await storage.initializeAsync();
      assert.deepEqual(listStored(), [
        "2026-03-01/cam_2026-03-01-08-05.jpg",
        "cam_2026-03-01-08-00.jpg",
      ]);

      rename.restore();
      await storage.initializeAsync();
      assert.equal(storage.imageCount, 2);
    });
  });

  it("lists only day directories, oldest first", async function () {
    addImage("2026-03-02/a.jpg");
    addImage("2026-03-01/a.jpg");
    addImage("exports/a.jpg");

    assert.deepEqual(await storage.getDayNamesAsync(), ["2026-03-01", "2026-03-02"]);
  });

  describe("applyRetentionAsync", function () {
    it("keeps a whole day until its last image is past the retention period", async function () {
      addImage("2026-03-01/a.jpg", new Date(2026, 2, 1, 8));
      addImage("2026-03-01/b.jpg", new Date(2026, 2, 1, 19, 55));
      addImage("2026-03-31/a.jpg", new Date(2026, 2, 31, 8));

      await storage.applyRetentionAsync(100, 30, new Date(2026, 2, 31, 14));
      assert.deepEqual(listStored(), ["2026-03-01/a.jpg", "2026-03-01/b.jpg", "2026-03-31/a.jpg"]);

      await storage.applyRetentionAsync(100, 30, new Date(2026, 2, 31, 20));
      assert.deepEqual(listStored(), ["2026-03-31/a.jpg"]);
      assert.equal(storage.imageCount, 1);
      assert.equal(storage.imageBytes, 4);
    });

    it("keeps an overnight day until its images from the next morning expire", async function () {
      addImage("2026-03-01/a.jpg", new Date(2026, 2, 1, 21));
      addImage("2026-03-01/b.jpg", new Date(2026, 2, 2, 8, 55));

      await storage.applyRetentionAsync(100, 5, new Date(2026, 2, 7, 8));
      assert.lengthOf(listStored(), 2);

      await storage.applyRetentionAsync(100, 5, new Date(2026, 2, 7, 9));
      assert.deepEqual(listStored(), []);
    });

    it("removes the oldest whole days until the rest fit the size limit", async function () {
      for (const day of ["2026-03-01", "2026-03-02", "2026-03-03"]) {
        addImage(`${day}/a.jpg`, new Date(), mebibyte);
        addImage(`${day}/b.jpg`, new Date(), mebibyte);
      }

      await storage.applyRetentionAsync(5, 0);

      assert.deepEqual(await storage.getDayNamesAsync(), ["2026-03-02", "2026-03-03"]);
      assert.equal(storage.imageBytes, 4 * mebibyte);
    });

    it("trims the newest day, oldest image first, when it is over the limit alone", async function () {
      addImage("2026-03-01/a.jpg", new Date(2026, 2, 1, 8), mebibyte);
      addImage("2026-03-02/late.jpg", new Date(2026, 2, 2, 10), mebibyte);
      addImage("2026-03-02/early.jpg", new Date(2026, 2, 2, 8), mebibyte);
      addImage("2026-03-02/middle.jpg", new Date(2026, 2, 2, 9), mebibyte);

      await storage.applyRetentionAsync(1.5, 0);

      assert.deepEqual(listStored(), ["2026-03-02/late.jpg"]);
    });

    it("removes days that never got an image, except the newest", async function () {
      fs.mkdirSync(path.join(root, "2026-03-01"), { recursive: true });
      addImage("2026-03-02/a.jpg", new Date());
      fs.mkdirSync(path.join(root, "2026-03-03"));

      await storage.applyRetentionAsync(Infinity, 0);

      assert.deepEqual(await storage.getDayNamesAsync(), ["2026-03-02", "2026-03-03"]);
    });

    it("removes nothing by age when the retention period is 0", async function () {
      addImage("2020-01-01/a.jpg", new Date(2020, 0, 1));

      await storage.applyRetentionAsync(Infinity, 0);

      assert.lengthOf(listStored(), 1);
    });

    it("keeps counting an image it cannot remove, and removes it next time", async function () {
      const old = new Date(2020, 0, 1);
      addImage("2020-01-01/stuck.jpg", old);
      addImage("2020-01-01/other.jpg", old);
      const rm = sinon.stub(fs.promises, "rm").callThrough();
      rm.withArgs(path.join(root, "2020-01-01/stuck.jpg")).rejects(new Error("EBUSY"));

      await storage.applyRetentionAsync(100, 5);
      assert.deepEqual(listStored(), ["2020-01-01/stuck.jpg"]);
      assert.equal(storage.imageCount, 1);

      rm.restore();
      await storage.applyRetentionAsync(100, 5);
      assert.deepEqual(listStored(), []);
    });

    it("lists each directory once, however many images it removes", async function () {
      for (let i = 0; i < 5; i++) {
        addImage(`2020-01-01/${i}.jpg`, new Date(2020, 0, 1));
      }
      const readdir = sinon.spy(fs.promises, "readdir");

      await storage.applyRetentionAsync(100, 5);

      assert.equal(readdir.callCount, 2);
      assert.deepEqual(listStored(), []);
    });
  });

  it("clears every day but leaves other files", async function () {
    addImage("2026-03-01/a.jpg");
    addImage("2026-03-02/a.jpg");
    addImage("exports/a.jpg");
    await storage.initializeAsync();

    await storage.clearAsync();

    assert.deepEqual(listStored(), ["exports/a.jpg"]);
    assert.equal(storage.imageCount, 0);
    assert.equal(storage.imageBytes, 0);
  });
});
