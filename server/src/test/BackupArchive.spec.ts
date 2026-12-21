import { assert } from "chai";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import winston from "winston";
import { ISystemRepository } from "../database/repositories/system/ISystemRepository";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { app } from "./setup";

describe("Backup archive", function () {
  this.timeout(60000);

  let directory: string;

  before(async () => {
    directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sproot-backup-test-"));
  });

  after(async () => {
    await fs.promises.rm(directory, { recursive: true, force: true });
  });

  it("is a zstd archive that pg_restore can read in full", async () => {
    const file = path.join(directory, "backup.sproot");
    const system = app.get(DI_KEYS.SprootDB).system as ISystemRepository;

    await system.backupDatabaseAsync(
      process.env["DATABASE_HOST"]!,
      parseInt(process.env["DATABASE_PORT"]!),
      process.env["DATABASE_USER"]!,
      process.env["DATABASE_PASSWORD"]!,
      file,
      winston.createLogger({ silent: true }),
    );

    const run = promisify(execFile);
    const { stdout: contents } = await run("pg_restore", ["--list", file]);
    assert.match(contents, /Compression: zstd/);
    assert.match(contents, /TABLE DATA public settings /);

    // Without a target database, pg_restore decompresses the whole archive and prints it as SQL.
    const { stdout: sql } = await run("pg_restore", ["--file=-", file], {
      maxBuffer: 512 * 1024 * 1024,
    });
    assert.include(sql, "COPY public.settings ");
    assert.include(sql, "PostgreSQL database dump complete");
  });
});
