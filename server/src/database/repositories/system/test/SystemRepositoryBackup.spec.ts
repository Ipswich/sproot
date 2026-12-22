import { assert } from "chai";
import { Knex } from "knex";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as winston from "winston";
import { SystemRepository } from "../SystemRepository";

describe("SystemRepository backupDatabaseAsync", () => {
  const originalPath = process.env["PATH"];
  const logger = winston.createLogger({ silent: true });
  const repository = new SystemRepository({
    client: { database: () => "sproot-unit" },
  } as unknown as Knex);
  let directory: string;
  let outputFile: string;

  beforeEach(async () => {
    directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sproot-fake-pg-"));
    outputFile = path.join(directory, "out.sproot");
    process.env["PATH"] = `${directory}:${originalPath}`;
    await writeToolAsync("pg_restore", "exit 0");
  });

  afterEach(async () => {
    process.env["PATH"] = originalPath;
    await fs.promises.rm(directory, { recursive: true, force: true });
  });

  /** Puts a shell script ahead of the real tool on the PATH. */
  async function writeToolAsync(name: string, script: string): Promise<void> {
    await fs.promises.writeFile(path.join(directory, name), `#!/bin/sh\n${script}\n`, {
      mode: 0o755,
    });
  }

  async function backUpAsync(file: string = outputFile): Promise<Error | null> {
    try {
      await repository.backupDatabaseAsync("db-host", 5433, "user", "secret", file, logger);
      return null;
    } catch (error) {
      return error as Error;
    }
  }

  it("writes pg_dump's output to the file", async () => {
    await writeToolAsync("pg_dump", "printf 'archive contents'");

    assert.isNull(await backUpAsync());
    assert.equal(await fs.promises.readFile(outputFile, "utf8"), "archive contents");
    assert.isFalse(fs.existsSync(`${outputFile}.partial`));
  });

  it("runs pg_dump at the lowest CPU priority with zstd compression", async () => {
    await writeToolAsync("pg_dump", 'nice; echo "$PGPASSWORD"; printf "%s\\n" "$@"');

    assert.isNull(await backUpAsync());
    const [niceness, password, ...args] = (await fs.promises.readFile(outputFile, "utf8"))
      .trim()
      .split("\n");
    assert.equal(niceness, "19");
    assert.equal(password, "secret");
    assert.deepEqual(args, [
      "--host=db-host",
      "--port=5433",
      "--username=user",
      "--format=custom",
      "--compress=zstd:3",
      "--no-owner",
      "--no-privileges",
      "--exclude-table-data=public.user_sessions",
      "sproot-unit",
    ]);
  });

  it("reports pg_dump's error and leaves no file when it fails partway", async () => {
    await writeToolAsync("pg_dump", "printf partial; echo 'connection lost' >&2; exit 1");

    assert.equal((await backUpAsync())?.message, "pg_dump exited with 1: connection lost");
    assert.isFalse(fs.existsSync(outputFile));
    assert.isFalse(fs.existsSync(`${outputFile}.partial`));
  });

  it("rejects an empty archive", async () => {
    await writeToolAsync("pg_dump", "exit 0");

    assert.equal((await backUpAsync())?.message, "pg_dump produced an empty backup archive");
    assert.isFalse(fs.existsSync(outputFile));
  });

  it("leaves no file when the archive is invalid", async () => {
    await writeToolAsync("pg_dump", "printf garbage");
    await writeToolAsync("pg_restore", "echo 'not an archive' >&2; exit 1");

    assert.equal((await backUpAsync())?.message, "pg_restore exited with 1: not an archive");
    assert.isFalse(fs.existsSync(outputFile));
    assert.isFalse(fs.existsSync(`${outputFile}.partial`));
  });

  it("reports the write error when the file cannot be written", async () => {
    await writeToolAsync("pg_dump", "exec cat /dev/zero");

    const error = await backUpAsync(path.join(directory, "missing", "out.sproot"));

    assert.propertyVal(error, "code", "ENOENT");
  });

  it("rejects when the command cannot be started", async () => {
    process.env["PATH"] = path.join(directory, "missing");

    const error = await backUpAsync();

    assert.include(error?.message, "spawn nice ENOENT");
  });
});
