import { assert } from "chai";
import { Knex, knex as createKnex } from "knex";
import { app } from "./setup";
import { getKnexConfigForEnvironment } from "../knexfile";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { SystemRepository } from "../database/repositories/system/SystemRepository";

const LIMITED_ROLE = `sproot_statistics_${process.pid}`;
const HISTORY_TABLES = [
  "sensor_data",
  "output_data",
  ...["sensor_data", "output_data", "output_power"].flatMap((name) => [
    `${name}_5m`,
    `${name}_1h`,
    `${name}_1d`,
  ]),
];

describe("Postgres statistics", function () {
  this.timeout(20000);

  let knex: Knex;
  let repository: SystemRepository;

  before(() => {
    knex = app.get(DI_KEYS.KnexConnection);
    repository = new SystemRepository(knex);
  });

  it("counts connections by state and times the oldest transaction", async () => {
    const other = createKnex({
      ...getKnexConfigForEnvironment("test")!,
      pool: { min: 0, max: 1 },
    });
    const transaction = await other.transaction();
    try {
      await transaction.raw("SELECT 1");
      await new Promise((resolve) => setTimeout(resolve, 50));

      const activity = await repository.getPostgresActivityAsync();

      assert.isAtLeast(activity.connections.idleInTransaction, 1);
      assert.isAtLeast(activity.longestTransactionSeconds, 0.05);
      assert.isAtLeast(activity.connectionLimit, 1);
      assert.isBelow(activity.startedAt.getTime(), Date.now());
    } finally {
      await transaction.rollback();
      await other.destroy();
    }
  });

  it("returns every total as a number", async () => {
    const { startedAt, connections, ...totals } = await repository.getPostgresActivityAsync();

    assert.instanceOf(startedAt, Date);
    for (const [name, value] of Object.entries({ ...connections, ...totals })) {
      assert.isNumber(value, name);
      assert.isAtLeast(value, 0, name);
    }
    assert.isAbove(totals.commits, 0);
    assert.isAbove(totals.blocksFromCache, 0);
  });

  it("reports data written to tables and to the write-ahead log", async () => {
    const io = await repository.getPostgresIoAsync();

    for (const object of ["relation", "wal"]) {
      const files = io.find((entry) => entry.object === object);
      assert.isDefined(files, object);
      assert.isAbove(files.writtenBytes, 0, object);
      assert.isAtLeast(files.readBytes, 0, object);
    }
  });

  it("reports the memory and CPU time of the Postgres container", async () => {
    const memory = await repository.getPostgresMemoryAsync();
    const cpu = await repository.getPostgresCpuAsync();

    assert.isNotNull(memory);
    assert.isAbove(memory.privateBytes, 0);
    assert.isAbove(memory.sharedBytes, 0);
    assert.isAbove(memory.fileBytes, 0);
    assert.isNotNull(cpu);
    assert.isAbove(cpu.userSeconds, 0);
    assert.isAbove(cpu.systemSeconds, 0);
  });

  it("reports no memory or CPU time for a user who may not read server files", async () => {
    await knex.raw("CREATE ROLE ??", [LIMITED_ROLE]);
    try {
      await knex.transaction(async (transaction) => {
        await transaction.raw("SET LOCAL ROLE ??", [LIMITED_ROLE]);
        const limited = new SystemRepository(transaction);
        assert.isNull(await limited.getPostgresMemoryAsync());
        assert.isNull(await limited.getPostgresCpuAsync());
      });
    } finally {
      await knex.raw("DROP ROLE ??", [LIMITED_ROLE]);
    }
  });

  it("sizes each history table and combines the rest", async () => {
    const sizes = await repository.getTableSizesAsync();

    assert.sameMembers(
      sizes.map(({ table }) => table),
      [...HISTORY_TABLES, "other"],
    );
    for (const { table, sizeBytes } of sizes) {
      assert.isAbove(sizeBytes, 0, table);
    }
  });
});
