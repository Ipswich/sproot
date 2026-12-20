import { getKnexConfigForEnvironment } from "../knexfile";
import knex, { Knex } from "knex";
import type { StartupTrace } from "../telemetry/Startup";

const ADMIN_DATABASE_NAME = "postgres";
const UPDATABLE_EXTENSIONS = ["timescaledb", "timescaledb_toolkit"];
const UNDEFINED_OBJECT_ERROR_CODE = "42704";

type CollationVersionUpgrade = { collate: string; from: string; to: string };

/** Glibc upgrades that leave the sort order of a locale unchanged, so no index needs rebuilding. */
const UNCHANGED_SORT_ORDER_UPGRADES: CollationVersionUpgrade[] = [
  { collate: "en_US.utf8", from: "2.36", to: "2.41" },
];

type DatabaseCollation = {
  datname: string;
  collate: string;
  recorded_version: string;
  actual_version: string | null;
};

export type KnexConnectionOptions = {
  ensureDatabase?: boolean;
  runMigrations?: boolean;
  runSeeds?: boolean;
  /** Records each step of connecting as a step of the server's startup. */
  startup?: Pick<StartupTrace, "stepAsync">;
};

export async function getKnexConnectionAsync(options: KnexConnectionOptions = {}): Promise<Knex> {
  const config = getKnexConfigForEnvironment(process.env["NODE_ENV"]);
  if (!config) {
    throw new Error("Invalid NODE_ENV, could not find knex configuration.");
  }
  const mergedOptions: Required<Omit<KnexConnectionOptions, "startup">> = {
    ensureDatabase: options.ensureDatabase ?? true,
    runMigrations: options.runMigrations ?? true,
    runSeeds: options.runSeeds ?? true,
  };
  const stepAsync = <T>(step: string, fn: () => Promise<T>): Promise<T> =>
    options.startup ? options.startup.stepAsync(step, fn) : fn();

  if (mergedOptions.ensureDatabase) {
    // Every other statement fails in a database whose TimescaleDB is older than the image provides.
    await stepAsync("admin extension updates", () => updateExtensionsAsync(getAdminConfig(config)));
    await stepAsync("collation refresh", () => refreshCollationVersionsAsync(config));
    await stepAsync("database creation", () => createDatabaseIfNotExistsAsync(config));
  }

  if (mergedOptions.runMigrations) {
    await stepAsync("extension updates", () => updateExtensionsAsync(config));
  }

  const connection = knex(config);
  try {
    if (mergedOptions.runMigrations) {
      await stepAsync("migrations", () => connection.migrate.latest());
    }

    if (mergedOptions.runSeeds) {
      await seedDatabaseAsync(connection);
    }
  } catch (error) {
    // The pool keeps idle connections open, which would keep the process alive.
    await connection.destroy();
    throw error;
  }

  return connection;
}

/**
 * Updates each installed TimescaleDB extension to the version the Postgres image provides, and
 * does nothing for one that is up to date or not installed. TimescaleDB accepts
 * `ALTER EXTENSION timescaledb UPDATE` only as the first statement of a session, before any other
 * statement loads the old library, so each update runs on a new connection of its own.
 */
export async function updateExtensionsAsync(config: Knex.Config): Promise<void> {
  for (const extension of UPDATABLE_EXTENSIONS) {
    // Knex runs `select version()` on each new connection unless the server version is configured.
    const connection = knex({ ...config, version: "18", pool: { min: 0, max: 1 } });
    try {
      await connection.raw(`ALTER EXTENSION ${extension} UPDATE;`);
    } catch (error) {
      if ((error as { code?: string }).code !== UNDEFINED_OBJECT_ERROR_CODE) {
        throw error;
      }
    } finally {
      await connection.destroy();
    }
  }
}

/**
 * Records the operating system's collation version on each database whose recorded version differs
 * only by a glibc upgrade that leaves the sort order unchanged. Postgres warns on every connection
 * to a database with a mismatched version, and refuses to copy a template database that has one.
 */
export async function refreshCollationVersionsAsync(config: Knex.Config): Promise<void> {
  const adminConnection = knex(getAdminConfig(config));
  try {
    const result = await adminConnection.raw<{ rows: DatabaseCollation[] }>(`
      SELECT datname, datcollate AS collate, datcollversion AS recorded_version,
        pg_database_collation_actual_version(oid) AS actual_version
      FROM pg_database
      WHERE datlocprovider = 'c' AND datcollversion IS NOT NULL`);
    for (const database of result.rows) {
      const sortOrderUnchanged = UNCHANGED_SORT_ORDER_UPGRADES.some(
        (upgrade) =>
          upgrade.collate === database.collate &&
          upgrade.from === database.recorded_version &&
          upgrade.to === database.actual_version,
      );
      if (sortOrderUnchanged) {
        await adminConnection.raw("ALTER DATABASE ?? REFRESH COLLATION VERSION;", [
          database.datname,
        ]);
      }
    }
  } finally {
    await adminConnection.destroy();
  }
}

function getAdminConfig(config: Knex.Config): Knex.Config {
  return {
    ...config,
    connection: {
      ...(config.connection as Record<string, unknown>),
      database: ADMIN_DATABASE_NAME,
    },
  };
}

async function createDatabaseIfNotExistsAsync(config: Knex.Config): Promise<boolean> {
  const databaseName = (config.connection as Record<string, unknown>)["database"] as
    string | undefined;
  if (!databaseName) {
    throw new Error("Knex configuration is missing a database name.");
  }

  const adminConnection = knex(getAdminConfig(config));

  try {
    const databaseExists =
      (await adminConnection("pg_database").where("datname", databaseName).first()) != null;
    if (databaseExists) {
      return false;
    }

    await adminConnection.raw(`CREATE DATABASE "${databaseName.replaceAll('"', '""')}";`);
    return true;
  } finally {
    await adminConnection.destroy();
  }
}

async function seedDatabaseAsync(connection: Knex) {
  if (process.env["NODE_ENV"] == "test") {
    const configuredExtensions = connection.client.config.seeds?.loadExtensions as
      string[] | undefined;
    const seedExtension = configuredExtensions?.[0] ?? ".ts";
    await connection.seed.run({ specific: `testSetup${seedExtension}` });
    await reseedDatabaseSequencesAsync(connection);
  }
}

async function reseedDatabaseSequencesAsync(connection: Knex): Promise<void> {
  const sequenceColumns = await connection
    .select<{ table_name: string; column_name: string }[]>("table_name", "column_name")
    .from("information_schema.columns")
    .where({ table_schema: "public" })
    .andWhere((builder) => {
      builder.where("is_identity", "YES").orWhere("column_default", "like", "nextval(%");
    });

  for (const { table_name: tableName, column_name: columnName } of sequenceColumns) {
    const sequenceResult = await connection.raw(
      "SELECT pg_get_serial_sequence(?, ?) AS sequence_name",
      [tableName, columnName],
    );
    const sequenceName = sequenceResult.rows?.[0]?.sequence_name as string | null | undefined;

    if (!sequenceName) {
      continue;
    }

    const maxValueResult = await connection(tableName).max<{ max: number | string | null }[]>(
      `${columnName} as max`,
    );
    const maxValue = normalizeNullableNumber(maxValueResult[0]?.max);

    if (maxValue == null) {
      await connection.raw("SELECT setval(?, 1, false)", [sequenceName]);
      continue;
    }

    await connection.raw("SELECT setval(?, ?, true)", [sequenceName, maxValue]);
  }
}

function normalizeNullableNumber(value: unknown): number | null {
  if (value == null) {
    return null;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "bigint") {
    return Number(value);
  }

  const normalizedValue = Number(value);
  return Number.isFinite(normalizedValue) ? normalizedValue : null;
}
