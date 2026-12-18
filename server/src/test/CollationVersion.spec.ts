import { assert } from "chai";
import { Knex } from "knex";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { getKnexConfigForEnvironment } from "../knexfile";
import { refreshCollationVersionsAsync } from "../database/KnexUtilities";

const REFRESHED_DATABASE = `sproot-collation-refreshed-${process.pid}`;
const UNVERIFIED_DATABASE = `sproot-collation-unverified-${process.pid}`;
const COPIED_DATABASE = `sproot-collation-copy-${process.pid}`;
const SCRATCH_DATABASES = [COPIED_DATABASE, REFRESHED_DATABASE, UNVERIFIED_DATABASE];

describe("Collation versions", function () {
  this.timeout(30000);

  let knex: Knex;

  const getRecordedVersionAsync = async (database: string): Promise<string> =>
    (await knex("pg_database").select("datcollversion").where("datname", database).first())
      .datcollversion;

  /** Records another glibc version on the database, as on a data volume from an older image. */
  const recordVersionAsync = (database: string, version: string) =>
    knex("pg_database").update("datcollversion", version).where("datname", database);

  before(async () => {
    knex = app.get(DI_KEYS.KnexConnection);
    for (const database of SCRATCH_DATABASES) {
      await knex.raw("DROP DATABASE IF EXISTS ??", [database]);
    }
    await knex.raw("CREATE DATABASE ??", [REFRESHED_DATABASE]);
    await knex.raw("CREATE DATABASE ??", [UNVERIFIED_DATABASE]);
  });

  after(async () => {
    for (const database of SCRATCH_DATABASES) {
      await knex.raw("DROP DATABASE IF EXISTS ??", [database]);
    }
  });

  it("refreshes a database recorded under glibc 2.36 so it can be copied again", async () => {
    const actual = await knex.raw<{ rows: { version: string }[] }>(
      `SELECT pg_database_collation_actual_version(oid) AS version
       FROM pg_database WHERE datname = ?`,
      [REFRESHED_DATABASE],
    );
    assert.equal(actual.rows[0]!.version, "2.41", "the Postgres image provides glibc 2.41");
    await recordVersionAsync(REFRESHED_DATABASE, "2.36");
    await recordVersionAsync(UNVERIFIED_DATABASE, "2.28");

    await refreshCollationVersionsAsync(getKnexConfigForEnvironment("test")!);

    assert.equal(await getRecordedVersionAsync(REFRESHED_DATABASE), "2.41");
    assert.equal(await getRecordedVersionAsync(UNVERIFIED_DATABASE), "2.28");
    await knex.raw("CREATE DATABASE ?? TEMPLATE ??", [COPIED_DATABASE, REFRESHED_DATABASE]);
  });
});
