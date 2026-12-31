import { ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import * as winston from "winston";
import { trackChildProcess } from "../../../telemetry/ChildProcesses";
import { WorkShareStream } from "../../../utils/WorkShareStream";

/**
 * The share of the time a backup spends working. pg_dump waits while its output is held back, and
 * PostgreSQL waits for pg_dump, so this limits the load a backup puts on both.
 */
const BACKUP_WORK_SHARE = 0.25;

const ADMIN_DATABASE_NAME = "postgres";

type ToolName = "pg_dump" | "pg_restore" | "psql";

export type PostgresServer = { host: string; port: number; user: string; password: string };

/** Backs up, restores and manages the databases of a Postgres server with its command line tools. */
export class PostgresTools {
  readonly #server: PostgresServer;
  readonly #logger: winston.Logger;

  constructor(server: PostgresServer, logger: winston.Logger) {
    this.#server = server;
    this.#logger = logger;
  }

  /** Writes an archive of the database, and leaves no file behind when that fails. */
  async backUpAsync(databaseName: string, outputFile: string): Promise<void> {
    const tempOutputFile = `${outputFile}.partial`;

    await fs.promises.rm(tempOutputFile, { force: true });

    try {
      await this.#dumpAsync(databaseName, tempOutputFile);

      const archiveStats = await fs.promises.stat(tempOutputFile);
      if (!archiveStats.isFile() || archiveStats.size === 0) {
        throw new Error("pg_dump produced an empty backup archive");
      }

      await validateArchiveAsync(tempOutputFile, this.#logger);
      await fs.promises.rename(tempOutputFile, outputFile);
    } catch (error) {
      await fs.promises.rm(tempOutputFile, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  /** Restores an archive into an existing, empty database. */
  async restoreAsync(archiveFile: string, databaseName: string): Promise<void> {
    await validateArchiveAsync(archiveFile, this.#logger);

    // The restore hooks are functions of the extension, which a new database does not have.
    await this.#runSqlAsync("CREATE EXTENSION IF NOT EXISTS timescaledb;", {}, databaseName);
    await this.#runSqlAsync("SELECT timescaledb_pre_restore();", {}, databaseName);
    await this.#runPgRestoreAsync(archiveFile, databaseName);
    await this.#runSqlAsync("SELECT timescaledb_post_restore();", {}, databaseName);
  }

  async createDatabaseAsync(databaseName: string): Promise<void> {
    await this.#runSqlAsync(`CREATE DATABASE :"databaseName";`, { databaseName });
  }

  async dropDatabaseIfExistsAsync(databaseName: string): Promise<void> {
    await this.#runSqlAsync(`DROP DATABASE IF EXISTS :"databaseName";`, { databaseName });
  }

  async terminateOtherConnectionsAsync(databaseName: string): Promise<void> {
    await this.#runSqlAsync(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :'databaseName' AND pid <> pg_backend_pid();`,
      { databaseName },
    );
  }

  /** Renames both databases in one transaction, so one always has the live name. */
  async swapDatabasesAsync(names: {
    live: string;
    replacement: string;
    old: string;
  }): Promise<void> {
    await this.#runSqlAsync(
      `BEGIN;
ALTER DATABASE :"live" RENAME TO :"old";
ALTER DATABASE :"replacement" RENAME TO :"live";
COMMIT;`,
      names,
    );
  }

  /** Runs pg_dump at the lowest CPU priority and rests it between bursts of work. */
  async #dumpAsync(databaseName: string, outputFile: string): Promise<void> {
    const dump = trackChildProcess(
      "pg_dump",
      spawn(
        "nice",
        [
          "-n",
          "19",
          "pg_dump",
          ...this.#getConnectionArguments(),
          "--format=custom",
          "--compress=zstd:3",
          "--no-owner",
          "--no-privileges",
          // Restoring a backup must not bring back sessions that have been signed out since.
          "--exclude-table-data=public.user_sessions",
          databaseName,
        ],
        {
          env: buildToolEnvironment(this.#server.password),
          stdio: ["ignore", "pipe", "pipe"],
        },
      ),
    );

    const [exit, write] = await Promise.allSettled([
      waitForToolAsync("pg_dump", dump, this.#logger),
      pipeline(
        dump.stdout,
        new WorkShareStream(BACKUP_WORK_SHARE),
        fs.createWriteStream(outputFile, { flush: true }),
      ),
    ]);

    if (exit.status === "rejected" && !(exit.reason instanceof ToolExitError)) {
      throw exit.reason;
    }
    // A failed write closes pg_dump's output and makes it exit too, so the write error is the cause.
    if (write.status === "rejected") {
      throw write.reason;
    }
    if (exit.status === "rejected") {
      throw exit.reason;
    }
  }

  async #runPgRestoreAsync(archiveFile: string, databaseName: string): Promise<void> {
    const restore = trackChildProcess(
      "pg_restore",
      spawn(
        "pg_restore",
        [
          ...this.#getConnectionArguments(),
          `--dbname=${databaseName}`,
          "--clean",
          "--if-exists",
          "--no-owner",
          "--no-privileges",
          "--single-transaction",
          "--exit-on-error",
          archiveFile,
        ],
        { env: buildToolEnvironment(this.#server.password) },
      ),
    );
    await waitForToolAsync("pg_restore", restore, this.#logger);
  }

  /** Each variable is available to the SQL as `:"name"` for an identifier or `:'name'` for a string. */
  async #runSqlAsync(
    sql: string,
    variables: Record<string, string>,
    databaseName: string = ADMIN_DATABASE_NAME,
  ): Promise<void> {
    const psql = trackChildProcess(
      "psql",
      spawn(
        "psql",
        [
          ...this.#getConnectionArguments(),
          `--dbname=${databaseName}`,
          "--set=ON_ERROR_STOP=on",
          "--no-psqlrc",
          "-f",
          "-",
        ],
        { env: buildToolEnvironment(this.#server.password) },
      ),
    );
    const assignments = Object.entries(variables).map(
      ([name, value]) => `\\set ${name} '${value}'`,
    );
    // Writing fails when psql exits before reading its input, which its exit code already reports.
    psql.stdin.on("error", () => {});
    psql.stdin.end([...assignments, sql].join("\n"));
    await waitForToolAsync("psql", psql, this.#logger);
  }

  #getConnectionArguments(): string[] {
    const { host, port, user } = this.#server;
    return [`--host=${host}`, `--port=${port}`, `--username=${user}`];
  }
}

/** Throws when the file is missing, empty or not an archive that pg_restore can read. */
export async function validateArchiveAsync(
  archiveFile: string,
  logger: winston.Logger,
): Promise<void> {
  let archiveStats: fs.Stats;

  try {
    archiveStats = await fs.promises.stat(archiveFile);
  } catch (error) {
    throw new Error(`Backup archive is not readable: ${(error as Error).message}`, {
      cause: error,
    });
  }

  if (!archiveStats.isFile()) {
    throw new Error("Backup archive path is not a file");
  }

  if (archiveStats.size === 0) {
    throw new Error("Backup archive is empty");
  }

  const restore = trackChildProcess(
    "pg_restore",
    spawn("pg_restore", ["--list", archiveFile], {
      env: buildToolEnvironment(),
      stdio: ["ignore", "ignore", "pipe"],
    }),
  );
  await waitForToolAsync("pg_restore", restore, logger);
}

class ToolExitError extends Error {}

/** Logs what the tool writes to stderr, and throws a `ToolExitError` with it when the tool fails. */
async function waitForToolAsync(
  toolName: ToolName,
  tool: ChildProcess,
  logger: winston.Logger,
): Promise<void> {
  const stderrChunks: string[] = [];
  tool.stderr?.on("data", (data) => {
    const chunk = data.toString();
    stderrChunks.push(chunk);
    logger.debug(`${toolName}:`, chunk);
  });

  const exitCode = await new Promise<number | null>((resolve, reject) => {
    tool.on("error", reject);
    tool.on("close", resolve);
  });
  if (exitCode !== 0) {
    throw new ToolExitError(buildExitMessage(toolName, exitCode, stderrChunks.join("")));
  }
}

function buildExitMessage(
  toolName: ToolName,
  exitCode: number | null,
  stderrOutput: string,
): string {
  const normalizedStderr = stderrOutput.trim();
  if (normalizedStderr.includes("server version mismatch")) {
    return [
      `${toolName} exited with ${exitCode ?? "unknown"}.`,
      "PostgreSQL backup/restore requires client tools that match the server major version.",
      "Install a PostgreSQL 18 client or run backups from an environment that provides a matching binary.",
      normalizedStderr,
    ].join(" ");
  }

  if (normalizedStderr.length > 0) {
    return `${toolName} exited with ${exitCode ?? "unknown"}: ${normalizedStderr}`;
  }

  return `${toolName} exited with ${exitCode ?? "unknown"}`;
}

function buildToolEnvironment(password?: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...(password ? { PGPASSWORD: password } : {}),
    LANG: process.env["LANG"] ?? "C.UTF-8",
    LC_ALL: process.env["LC_ALL"] ?? "C.UTF-8",
    LANGUAGE: process.env["LANGUAGE"] ?? "C.UTF-8",
  };
}
