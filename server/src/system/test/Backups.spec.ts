import { Backups } from "../../system/Backups";
import { ISystemRepository } from "../../database/repositories/system/ISystemRepository";
import winston from "winston";
import { assert } from "chai";
import sinon from "sinon";
import { tmpdir } from "os";
import { mkdtemp } from "fs/promises";
import path from "path";
import fs from "fs";

describe("Backups.ts", () => {
  let logger: winston.Logger;

  before(() => {
    logger = winston.createLogger({
      transports: [new winston.transports.Console({ silent: true })],
    });
  });

  describe("getByFileNameAsync", () => {
    it("should return null for non-existing file", async () => {
      const error = sinon.spy(logger, "error") as unknown as sinon.SinonSpy;
      try {
        const result = await Backups.getByFileNameAsync("non-existing-file", logger);
        assert.isNull(result);
        assert.isTrue(
          error.calledOnceWith("Failed to get backup file", {
            "sproot.backup.file": "non-existing-file",
            err: sinon.match.has("code", "ENOENT"),
          }),
        );
      } finally {
        error.restore();
      }
    });

    it("should return file stream and size for existing file", async () => {
      const tempDir = await mkdtemp(path.join(tmpdir(), "test-backup-"));
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir);
      }
      const tempFile = tempDir + "/test-backup-file.sproot";
      fs.writeFileSync(tempFile, "test data");

      const result = await Backups.getByFileNameAsync("test-backup-file", logger, tempDir);
      assert.isNotNull(result);
      assert.equal(result!.name, "test-backup-file.sproot");
      assert.equal(result!.size, fs.statSync(tempFile).size);
    });
  });

  describe("getLatestAsync", () => {
    let directory: string;

    beforeEach(async () => {
      directory = await mkdtemp(path.join(tmpdir(), "test-backup-"));
    });

    afterEach(async () => {
      await fs.promises.rm(directory, { recursive: true, force: true });
    });

    async function writeFileAsync(name: string, contents: string, modifiedAt: Date) {
      const file = path.join(directory, name);
      await fs.promises.writeFile(file, contents);
      await fs.promises.utimes(file, modifiedAt, modifiedAt);
    }

    it("should return the size and time of the newest completed backup", async () => {
      const newest = new Date("2026-12-20T00:01:00Z");
      await writeFileAsync("old.sproot", "a much older backup", new Date("2026-12-19T00:01:00Z"));
      await writeFileAsync("new.sproot", "newest", newest);
      await writeFileAsync("next.sproot.partial", "partial", new Date("2026-12-21T00:00:30Z"));

      assert.deepEqual(await Backups.getLatestAsync(directory), {
        sizeBytes: 6,
        completedAt: newest,
      });
    });

    it("should return null when there is no backup or no directory", async () => {
      assert.isNull(await Backups.getLatestAsync(directory));
      assert.isNull(await Backups.getLatestAsync(path.join(directory, "missing")));
    });
  });

  describe("lastGenerationSeconds", () => {
    let clock: sinon.SinonFakeTimers;

    beforeEach(() => {
      clock = sinon.useFakeTimers({ toFake: ["Date"] });
      sinon.stub(fs.promises, "mkdir").resolves();
    });

    afterEach(() => {
      sinon.restore();
      clock.restore();
    });

    function createRepository(backUpAsync: () => Promise<void>): ISystemRepository {
      return { backupDatabaseAsync: backUpAsync } as unknown as ISystemRepository;
    }

    it("should be the time of the last successful backup, and keep it when one fails", async () => {
      await Backups.createAsync(
        createRepository(async () => {
          clock.tick(90_500);
        }),
        logger,
      );
      assert.equal(Backups.lastGenerationSeconds, 90.5);

      let error: unknown;
      await Backups.createAsync(
        createRepository(async () => {
          clock.tick(1_000);
          throw new Error("disk full");
        }),
        logger,
      ).catch((e) => (error = e));

      assert.equal((error as Error).message, "disk full");
      assert.equal(Backups.lastGenerationSeconds, 90.5);
      assert.isFalse(Backups.isGeneratingBackup);
    });
  });

  describe("getCompletedFileNamesAsync", () => {
    it("should return an array of file names with the suffix `.sproot`", async () => {
      const tempDir = await mkdtemp(path.join(tmpdir(), "test-backup-"));
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir);
      }
      fs.writeFileSync(tempDir + "/backup1.sproot", "data1");
      fs.writeFileSync(tempDir + "/backup2.sproot", "data2");
      fs.writeFileSync(tempDir + "/backup3", "data3");
      fs.writeFileSync(tempDir + "/backup4.sql", "data4");

      const result = await Backups.getCompletedFileNamesAsync(tempDir);
      assert.isArray(result);
      assert.lengthOf(result, 2);
      assert.includeMembers(result, ["backup1", "backup2"]);
    });

    // it('should not include files created during an ongoing backup', async () => {
    //   const tempDir = await mkdtemp(path.join(tmpdir(), "test-backup-"));
    //   if (!fs.existsSync(tempDir)) {
    //     fs.mkdirSync(tempDir);
    //   }
    //   function deferred<T>() {
    //     let resolve!: (value: T | PromiseLike<T>) => void;
    //     let reject!: (reason?: any) => void;

    //     const promise = new Promise<T>((res, rej) => {
    //       resolve = res;
    //       reject = rej;
    //     })

    //     return { promise, resolve, reject };
    //   }
    //   const backupDeferred = deferred<void>();

    //   sinon
    //     .stub(sprootDBMock, "backupDatabaseAsync")
    //     .callsFake(async () => {
    //       await Promise.resolve();
    //       fs.writeFileSync(tempDir + "/new-file.sproot", "test data");

    //       return backupDeferred.promise;
    //     });

    //   const existingFile = tempDir + "/started-here.sproot";
    //   fs.writeFileSync(existingFile, "test data");

    //   // Start the backup process
    //   assert.isFalse(Backups.isGeneratingBackup)
    //   const createPromise = Backups.createAsync(sprootDBMock, logger);

    //   // Allow the backup to start (and grab files)
    //   await Promise.resolve();
    //   assert.isTrue(Backups.isGeneratingBackup)
    //   const result = await Backups.getCompletedFileNamesAsync(tempDir);
    //   backupDeferred.resolve();

    //   // Wait for the backup to finish
    //   await createPromise;
    //   assert.isFalse(Backups.isGeneratingBackup)
    //   assert.isArray(result);
    //   assert.lengthOf(result, 1);
    //   assert.includeMembers(result, ["started-here"]);
    // });

    it("should return file names sorted by modification time descending", async () => {
      const tempDir = await mkdtemp(path.join(tmpdir(), "test-backup-"));
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir);
      }
      const file1 = tempDir + "/backup1.sproot";
      const file2 = tempDir + "/backup2.sproot";
      const file3 = tempDir + "/backup3.sproot";

      fs.writeFileSync(file1, "data1");
      await new Promise((r) => setTimeout(r, 10)); // Ensure different mtime
      fs.writeFileSync(file2, "data2");
      await new Promise((r) => setTimeout(r, 10)); // Ensure different mtime
      fs.writeFileSync(file3, "data3");

      const result = await Backups.getCompletedFileNamesAsync(tempDir);
      assert.isArray(result);
      assert.lengthOf(result, 3);
      assert.deepEqual(result, ["backup3", "backup2", "backup1"]);
    });

    it("should return an empty array if no backup files exist", async () => {
      const tempDir = await mkdtemp(path.join(tmpdir(), "test-backup-"));
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir);
      }

      const result = await Backups.getCompletedFileNamesAsync(tempDir);
      assert.isArray(result);
      assert.lengthOf(result, 0);
    });

    it("should return an empty array for non-existing directory", async () => {
      const result = await Backups.getCompletedFileNamesAsync("/non/existing/directory");
      assert.isArray(result);
      assert.lengthOf(result, 0);
    });
  });

  describe("runRetentionPolicyAsync", () => {
    it("should delete files older than the configured retention duration", async () => {
      const tempDir = await mkdtemp(path.join(tmpdir(), "test-backup-"));
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir);
      }
      const oldFile = tempDir + "/old-backup.sproot";
      const newFile = tempDir + "/new-backup.sproot";
      fs.writeFileSync(oldFile, "old data");
      fs.writeFileSync(newFile, "new data");

      // Set the mtime of the old file to 31 days ago
      const oldDate = new Date();
      oldDate.setDate(oldDate.getDate() - 31);
      fs.utimesSync(oldFile, oldDate, oldDate);

      await Backups.runRetentionPolicyAsync(logger, tempDir, "30 days");

      assert.isFalse(fs.existsSync(oldFile), "Old backup file should be deleted");
      assert.isTrue(fs.existsSync(newFile), "New backup file should not be deleted");
    });

    it("should warn and delete nothing for an invalid retention duration", async () => {
      const tempDir = await mkdtemp(path.join(tmpdir(), "test-backup-"));
      const oldFile = tempDir + "/old-backup.sproot";
      fs.writeFileSync(oldFile, "old data");
      const oldDate = new Date();
      oldDate.setDate(oldDate.getDate() - 31);
      fs.utimesSync(oldFile, oldDate, oldDate);
      const warn = sinon.spy(logger, "warn") as unknown as sinon.SinonSpy;

      try {
        await Backups.runRetentionPolicyAsync(logger, tempDir, "forever");

        assert.isTrue(fs.existsSync(oldFile));
        assert.isTrue(
          warn.calledOnceWith("Skipping backup retention policy due to invalid duration", {
            "sproot.backup.retention_duration": "forever",
          }),
        );
      } finally {
        warn.restore();
      }
    });
  });
});
