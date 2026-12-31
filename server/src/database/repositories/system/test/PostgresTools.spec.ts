import { assert } from "chai";
import { Knex } from "knex";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as winston from "winston";
import { PostgresTools, validateArchiveAsync } from "../PostgresTools";
import { SystemRepository } from "../SystemRepository";

describe("PostgresTools", () => {
  const originalPath = process.env["PATH"];
  const logger = winston.createLogger({ silent: true });
  const server = { host: "db-host", port: 5433, user: "user", password: "secret" };
  const tools = new PostgresTools(server, logger);
  let directory: string;
  let archiveFile: string;
  let callsFile: string;

  beforeEach(async () => {
    directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sproot-fake-pg-"));
    archiveFile = path.join(directory, "backup.sproot");
    callsFile = path.join(directory, "calls");
    await fs.promises.writeFile(archiveFile, "archive contents");
    process.env["PATH"] = `${directory}:${originalPath}`;
    await writeToolAsync("psql", `cat >> ${callsFile}; echo >> ${callsFile}`);
    await writeToolAsync("pg_restore", `echo "pg_restore $@" >> ${callsFile}`);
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

  const readCallsAsync = async () =>
    (await fs.promises.readFile(callsFile, "utf8")).trim().split("\n");

  async function captureErrorAsync(promise: Promise<void>): Promise<Error> {
    return promise.then(
      () => assert.fail("Expected a rejection"),
      (error: Error) => error,
    );
  }

  it("connects to the given server and stops at the first SQL error", async () => {
    await writeToolAsync("psql", `echo "$PGPASSWORD" "$@" > ${callsFile}`);

    await tools.createDatabaseAsync("new-database");

    assert.deepEqual(await readCallsAsync(), [
      "secret --host=db-host --port=5433 --username=user --dbname=postgres --set=ON_ERROR_STOP=on --no-psqlrc -f -",
    ]);
  });

  it("passes names as variables instead of writing them into the SQL", async () => {
    await tools.dropDatabaseIfExistsAsync("old-database");

    assert.deepEqual(await readCallsAsync(), [
      "\\set databaseName 'old-database'",
      'DROP DATABASE IF EXISTS :"databaseName";',
    ]);
  });

  it("restores between the TimescaleDB hooks", async () => {
    await tools.restoreAsync(archiveFile, "target");

    assert.deepEqual(await readCallsAsync(), [
      `pg_restore --list ${archiveFile}`,
      "CREATE EXTENSION IF NOT EXISTS timescaledb;",
      "SELECT timescaledb_pre_restore();",
      `pg_restore --host=db-host --port=5433 --username=user --dbname=target --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error ${archiveFile}`,
      "SELECT timescaledb_post_restore();",
    ]);
  });

  it("reports what the tool wrote when it fails", async () => {
    await writeToolAsync("psql", "cat > /dev/null; echo 'permission denied' >&2; exit 3");

    const error = await captureErrorAsync(tools.createDatabaseAsync("new-database"));

    assert.equal(error.message, "psql exited with 3: permission denied");
  });

  it("reports the failure when psql exits without reading its input", async () => {
    await writeToolAsync("psql", "exec <&-; echo 'connection refused' >&2; sleep 0.1; exit 2");
    const longName = "x".repeat(1_000_000);

    const error = await captureErrorAsync(tools.dropDatabaseIfExistsAsync(longName));

    assert.equal(error.message, "psql exited with 2: connection refused");
  });

  it("explains a version mismatch", async () => {
    await writeToolAsync(
      "pg_restore",
      "echo 'aborting because of server version mismatch' >&2; exit 1",
    );

    const error = await captureErrorAsync(validateArchiveAsync(archiveFile, logger));

    assert.include(error.message, "Install a PostgreSQL 18 client");
  });

  it("rejects an archive that is missing, empty or a directory", async () => {
    const emptyFile = path.join(directory, "empty.sproot");
    await fs.promises.writeFile(emptyFile, "");

    for (const [file, message] of [
      [path.join(directory, "missing.sproot"), "Backup archive is not readable"],
      [emptyFile, "Backup archive is empty"],
      [directory, "Backup archive path is not a file"],
    ] as const) {
      assert.include(
        (await captureErrorAsync(validateArchiveAsync(file, logger))).message,
        message,
      );
    }
  });

  it("drops the unfinished database, and swaps nothing, when a restore fails", async () => {
    await writeToolAsync("pg_restore", `[ "$1" = "--list" ] || { echo 'bad data' >&2; exit 1; }`);
    const repository = new SystemRepository({
      client: { database: () => "live" },
    } as unknown as Knex);

    const error = await captureErrorAsync(
      repository.swapRestoreDatabaseAsync("db-host", 5433, "user", "secret", archiveFile, logger),
    );

    assert.equal(error.message, "pg_restore exited with 1: bad data");
    const calls = await readCallsAsync();
    assert.deepEqual(calls.slice(-2), [
      "\\set databaseName 'live-restore'",
      'DROP DATABASE IF EXISTS :"databaseName";',
    ]);
    assert.isFalse(calls.some((call) => call.includes("RENAME")));
  });
});
