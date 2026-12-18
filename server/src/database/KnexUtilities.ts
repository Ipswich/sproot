import { getKnexConfigForEnvironment } from "../knexfile";
import knex, { Knex } from "knex";

const ADMIN_DATABASE_NAME = "postgres";
const UPDATABLE_EXTENSIONS = ["timescaledb", "timescaledb_toolkit"];
const UNDEFINED_OBJECT_ERROR_CODE = "42704";

export type KnexConnectionOptions = {
  ensureDatabase?: boolean;
  runMigrations?: boolean;
  runSeeds?: boolean;
};

export async function getKnexConnectionAsync(options: KnexConnectionOptions = {}): Promise<Knex> {
  const config = getKnexConfigForEnvironment(process.env["NODE_ENV"]);
  if (!config) {
    throw new Error("Invalid NODE_ENV, could not find knex configuration.");
  }
  const mergedOptions: Required<KnexConnectionOptions> = {
    ensureDatabase: options.ensureDatabase ?? true,
    runMigrations: options.runMigrations ?? true,
    runSeeds: options.runSeeds ?? true,
  };

  if (mergedOptions.ensureDatabase) {
    await createDatabaseIfNotExistsAsync(config);
  }

  if (mergedOptions.runMigrations) {
    await updateExtensionsAsync(config);
  }

  const connection = knex(config);
  try {
    if (mergedOptions.runMigrations) {
      await connection.migrate.latest();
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

async function createDatabaseIfNotExistsAsync(config: Knex.Config): Promise<boolean> {
  const connectionConfiguration = { ...(config.connection as Record<string, unknown>) };
  const databaseName = connectionConfiguration["database"] as string | undefined;
  if (!databaseName) {
    throw new Error("Knex configuration is missing a database name.");
  }

  const adminConfig: Knex.Config = {
    ...config,
    connection: {
      ...connectionConfiguration,
      database: ADMIN_DATABASE_NAME,
    },
  };

  const adminConnection = knex(adminConfig);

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
