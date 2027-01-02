import {
  systemBackupCreateHandlerAsync,
  systemBackupCreateStatusHandlerAsync,
  systemBackupDownloadHandlerAsync,
  systemBackupListHandlerAsync,
  systemBackupRestoreHandlerAsync,
} from "../BackupHandlers";
import { Request, Response } from "express";
import { assert } from "chai";
import sinon, { SinonSpy } from "sinon";
import winston from "winston";
import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import fs from "fs";
import path from "path";
import { tmpdir } from "os";
import { PassThrough, Readable } from "stream";
import { Backups } from "../../../../system/Backups";

describe("BackupHandlers.ts", () => {
  let logger: winston.Logger;
  before(() => {
    logger = winston.createLogger({
      transports: [new winston.transports.Console({ silent: true })],
    });
  });

  describe("systemBackupListHandlerAsync", () => {
    it("should return 200 and a list of backup file names", async () => {
      const response = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const result = (await systemBackupListHandlerAsync(
        {} as Request,
        response,
      )) as SuccessResponse;
      assert.equal(result.statusCode, 200);
      assert.equal(result.timestamp, response.locals["defaultProperties"]["timestamp"]);
      assert.equal(result.requestId, response.locals["defaultProperties"]["requestId"]);
      assert.isArray(result.content!.data);
    });

    it("should return 500 with the reason, and log it, when the list cannot be read", async () => {
      const failure = new Error("EACCES: permission denied");
      const listStub = sinon.stub(Backups, "getCompletedFileNamesAsync").rejects(failure);
      const logError = sinon.stub();
      const request = {
        app: { get: () => ({ error: logError }) },
        originalUrl: "/api/v2/system/backups",
      } as unknown as Request;
      try {
        const result = await systemBackupListHandlerAsync(request, {
          locals: { defaultProperties: { timestamp: "now", requestId: "r" } },
        } as unknown as Response);

        assert.deepEqual(result, {
          statusCode: 500,
          error: {
            name: "Internal Server Error",
            url: "/api/v2/system/backups",
            details: ["Failed to list backups: EACCES: permission denied"],
          },
          timestamp: "now",
          requestId: "r",
        });
        assert.isTrue(logError.calledOnceWith("Failed to list backups", { err: failure }));
      } finally {
        listStub.restore();
      }
    });
  });

  describe("systemBackupDownloadHandlerAsync", () => {
    it("should return a 200 and stream the backup file when it exists", async () => {
      const tempDir = path.join(
        tmpdir(),
        `test-backup-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      );
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir);
      }
      const tempFileName = "test-backup-file.sproot";
      const tempFilePath = path.join(tempDir, tempFileName);
      fs.writeFileSync(tempFilePath, "test data");

      const original = Backups.getByFileNameAsync;

      sinon.stub(Backups, "getByFileNameAsync").callsFake((fileName, logger, _directory) => {
        return original.call(Backups, fileName, logger, tempDir);
      });

      const responseStream = new PassThrough();
      responseStream.resume();
      const response = Object.assign(responseStream, {
        status: sinon.stub().returnsThis(),
        setHeader: sinon.stub().returnsThis(),
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      }) as unknown as Response;
      const request = {
        params: { fileName: "test-backup-file" },
        app: {
          get: (_dependency: string) => logger,
        },
      } as unknown as Request;

      await systemBackupDownloadHandlerAsync(request, response as unknown as Response);
      assert.isTrue((response.status as SinonSpy).calledWith(200));
      assert.isTrue(
        (response.setHeader as SinonSpy).calledWith("Content-Type", "application/octet-stream"),
      );
      assert.isTrue(
        (response.setHeader as SinonSpy).calledWith(
          "Content-Disposition",
          `attachment; filename=${tempFileName}`,
        ),
      );
      assert.isTrue(
        (response.setHeader as SinonSpy).calledWith(
          "Content-Length",
          fs.statSync(tempFilePath).size.toString(),
        ),
      );

      fs.unlinkSync(tempFilePath);
      fs.rmdirSync(tempDir);
      sinon.restore();
    });

    it("should return 400 if fileName is not provided", async () => {
      const response = {
        status: sinon.stub().returnsThis(),
        json: sinon.stub().returnsThis(),
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const request = {
        params: {},
        app: {
          get: (_dependency: string) => logger,
        },
      } as unknown as Request;

      await systemBackupDownloadHandlerAsync(request, response as unknown as Response);
      assert.isTrue((response.status as SinonSpy).calledWith(400));
      assert.isTrue((response.json as SinonSpy).calledOnce);
      assert.equal(
        (response.json as SinonSpy).calledWithExactly({
          statusCode: 400,
          error: {
            name: "Bad Request",
            url: request.originalUrl,
            details: ["Backup file name is required"],
          },
          ...response.locals["defaultProperties"],
        }),
        true,
      );
    });

    it("should return 404 if backup file does not exist", async () => {
      const response = {
        status: sinon.stub().returnsThis(),
        json: sinon.stub().returnsThis(),
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const request = {
        params: { fileName: "non-existing-file-lol" },
        originalUrl: "/api/v2/system/backups/non-existing-file-lol",
        app: {
          get: (_dependency: string) => logger,
        },
      } as unknown as Request;

      await systemBackupDownloadHandlerAsync(request, response as unknown as Response);
      assert.isTrue((response.status as SinonSpy).calledWith(404));
      assert.isTrue((response.json as SinonSpy).calledOnce);
      assert.equal(
        (response.json as SinonSpy).calledWith({
          statusCode: 404,
          error: {
            name: "Not Found",
            url: request.originalUrl,
            details: ["Backup file 'non-existing-file-lol' not found"],
          },
          ...response.locals["defaultProperties"],
        }),
        true,
      );
    });
  });

  describe("systemBackupRestoreHandlerAsync", () => {
    let clock: sinon.SinonFakeTimers;
    let uploadRoot: string;
    let originalTmpdir: string | undefined;

    beforeEach(() => {
      originalTmpdir = process.env["TMPDIR"];
      uploadRoot = fs.mkdtempSync(path.join(tmpdir(), "backup-handlers-test-"));
      // The handler keeps a validated upload for the restore, under os.tmpdir(), which reads TMPDIR.
      process.env["TMPDIR"] = uploadRoot;
      clock = sinon.useFakeTimers({ toFake: ["setTimeout"] });
    });

    afterEach(() => {
      clock.restore();
      if (originalTmpdir === undefined) {
        delete process.env["TMPDIR"];
      } else {
        process.env["TMPDIR"] = originalTmpdir;
      }
      fs.rmSync(uploadRoot, { recursive: true, force: true });
    });

    it("should return a 202 when restore is initiated", async () => {
      const sprootDBMock = {
        system: {
          validateBackupArchiveAsync: sinon.stub().resolves(),
        },
      };
      const response = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const requestStream = new PassThrough();
      requestStream.end(Buffer.from("test backup data"));
      const request = Object.assign(requestStream, {
        params: { fileName: "test-backup-file.sproot" },
        app: {
          get: (dependency: string) => {
            if (dependency === "gracefulHaltAsync") {
              return (_fn: () => Promise<void>) => {
                return;
              };
            }

            if (dependency === "logger") {
              return logger;
            }

            return sprootDBMock;
          },
        },
      }) as unknown as Request;
      const result = (await systemBackupRestoreHandlerAsync(request, response)) as SuccessResponse;

      assert.equal(result.statusCode, 202);
      assert.equal(result.timestamp, response.locals["defaultProperties"]["timestamp"]);
      assert.equal(result.requestId, response.locals["defaultProperties"]["requestId"]);
      assert.isTrue(sprootDBMock.system.validateBackupArchiveAsync.calledOnce);
    });

    it("should return a 400 for invalid backup content", async () => {
      const sprootDBMock = {
        system: {
          validateBackupArchiveAsync: sinon.stub().rejects(new Error("pg_restore exited with 1")),
        },
      };
      const gracefulHaltSpy = sinon.spy();
      const response = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const requestStream = new PassThrough();
      requestStream.end(Buffer.from("INVALID DATA!"));
      const request = Object.assign(requestStream, {
        params: { fileName: "invalid-backup-file" },
        originalUrl: "/api/v2/system/backups/restore",
        app: {
          get: (dependency: string) => {
            if (dependency === "gracefulHaltAsync") {
              return async (_fn: () => Promise<void>) => {
                gracefulHaltSpy();
                return Promise.resolve();
              };
            }

            if (dependency === "logger") {
              return logger;
            }

            return sprootDBMock;
          },
        },
      }) as unknown as Request;
      const result = (await systemBackupRestoreHandlerAsync(request, response)) as SuccessResponse;

      assert.equal(result.statusCode, 400);
      assert.equal(result.timestamp, response.locals["defaultProperties"]["timestamp"]);
      assert.equal(result.requestId, response.locals["defaultProperties"]["requestId"]);
      assert.isTrue(sprootDBMock.system.validateBackupArchiveAsync.calledOnce);
      assert.isTrue(gracefulHaltSpy.notCalled);
    });

    it("should shut down and restore a validated backup once the response had time to be sent", async () => {
      const sprootDBMock = {
        system: {
          validateBackupArchiveAsync: sinon.stub().resolves(),
          swapRestoreDatabaseAsync: sinon.stub().resolves(),
        },
      };
      const response = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const requestStream = new PassThrough();
      requestStream.end(Buffer.from("VALID BACKUP DATA"));
      const request = Object.assign(requestStream, {
        params: { fileName: "invalid-backup-file" },
        app: {
          get: (dependency: string) => {
            if (dependency === "gracefulHaltAsync") {
              return (fn: () => Promise<void>) => {
                void fn();
              };
            }
            if (dependency === "logger") {
              return logger;
            }
            return sprootDBMock;
          },
        },
      }) as unknown as Request;
      const result = (await systemBackupRestoreHandlerAsync(request, response)) as SuccessResponse;
      assert.isTrue(sprootDBMock.system.swapRestoreDatabaseAsync.notCalled);
      clock.tick(3000);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(result.statusCode, 202);
      assert.equal(result.timestamp, response.locals["defaultProperties"]["timestamp"]);
      assert.equal(result.requestId, response.locals["defaultProperties"]["requestId"]);
      assert.isTrue(sprootDBMock.system.validateBackupArchiveAsync.calledOnce);
      assert.isTrue(sprootDBMock.system.swapRestoreDatabaseAsync.calledOnce);
    });

    for (const { outcome, restored, expected } of [
      { outcome: "succeeds", restored: true, expected: "Restore complete! System exiting now!" },
      { outcome: "fails", restored: false, expected: "Restore failed! System exiting now!" },
    ]) {
      it(`should log the outcome when the restore ${outcome}`, async () => {
        const restoreStub = sinon.stub(Backups, "restoreAsync").resolves(restored);
        const messages: string[] = [];
        const record = (message: string) => messages.push(message);
        let afterHalt: (() => Promise<void>) | undefined;
        const dependencies: Record<string, unknown> = {
          gracefulHaltAsync: (fn: () => Promise<void>) => (afterHalt = fn),
          logger: { info: record, warn: record },
        };
        const requestStream = new PassThrough();
        requestStream.end(Buffer.from("VALID BACKUP DATA"));
        const request = Object.assign(requestStream, {
          app: {
            get: (dependency: string) =>
              dependencies[dependency] ?? {
                system: { validateBackupArchiveAsync: sinon.stub().resolves() },
              },
          },
        }) as unknown as Request;
        const response = { locals: { defaultProperties: {} } } as unknown as Response;
        try {
          await systemBackupRestoreHandlerAsync(request, response);
          clock.tick(3000);
          await afterHalt!();

          assert.deepEqual(
            messages.filter((message) => message.includes("exiting now")),
            [expected],
          );
        } finally {
          restoreStub.restore();
        }
      });
    }

    it("should return a 500 if an exception occurs during restore", async () => {
      const requestStream = Readable.from(
        // eslint-disable-next-line require-yield -- The stream fails on its first read without producing data.
        (async function* () {
          throw new Error("SOMETHING BROKE");
        })(),
      );
      const response = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const request = Object.assign(requestStream, {
        params: { fileName: "test-backup-file.sproot" },
        app: {
          get: (_dependency: string) => {
            return async (_fn: () => Promise<void>) => {
              return Promise.reject();
            };
          },
        },
      }) as unknown as Request;
      const result = (await systemBackupRestoreHandlerAsync(request, response)) as SuccessResponse;
      assert.equal(result.statusCode, 500);
      assert.equal(result.timestamp, response.locals["defaultProperties"]["timestamp"]);
      assert.equal(result.requestId, response.locals["defaultProperties"]["requestId"]);
    });
  });

  describe("systemBackupCreateHandlerAsync", () => {
    it("should return 202 when backup creation is initiated", async () => {
      const sprootDBMock = {
        system: {
          backupDatabaseAsync: sinon.stub().resolves(),
        },
      };
      const response = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const request = {
        app: {
          get: (_dependency: string) => sprootDBMock,
        },
      } as unknown as Request;
      const result = (await systemBackupCreateHandlerAsync(request, response)) as SuccessResponse;
      assert.equal(result.statusCode, 202);
      assert.equal(result.timestamp, response.locals["defaultProperties"]["timestamp"]);
      assert.equal(result.requestId, response.locals["defaultProperties"]["requestId"]);
    });

    it("should return 202 and handle the rejection when the backup fails later", async () => {
      const createStub = sinon.stub(Backups, "createAsync").rejects(new Error("disk full"));
      const unhandledRejection = sinon.stub();
      process.on("unhandledRejection", unhandledRejection);
      try {
        const response = { locals: { defaultProperties: {} } } as unknown as Response;
        const request = { app: { get: () => ({ system: {} }) } } as unknown as Request;

        const result = await systemBackupCreateHandlerAsync(request, response);
        await new Promise((resolve) => setImmediate(resolve));

        assert.equal(result.statusCode, 202);
        assert.isTrue(createStub.calledOnce);
        assert.isTrue(unhandledRejection.notCalled);
      } finally {
        process.off("unhandledRejection", unhandledRejection);
        createStub.restore();
      }
    });
  });

  describe("systemBackupCreateStatusHandlerAsync", () => {
    it("should return a 200 and backup not in progress", async () => {
      const response = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const result = (await systemBackupCreateStatusHandlerAsync(response)) as SuccessResponse<{
        isGeneratingBackup?: boolean;
      }>;
      assert.equal(result.statusCode, 200);

      assert.equal(result.timestamp, response.locals["defaultProperties"]["timestamp"]);
      assert.equal(result.requestId, response.locals["defaultProperties"]["requestId"]);
      assert.equal(result.content!.data.isGeneratingBackup!, false);
    });
  });
});
