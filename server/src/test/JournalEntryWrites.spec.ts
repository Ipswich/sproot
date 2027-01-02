import { assert } from "chai";
import { SDBJournalEntry } from "@sproot/common/database/SDBJournalEntry";
import { Knex } from "knex";
import { EntriesRepository } from "../database/repositories/journals/entries/EntriesRepository";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { app } from "./setup";

const JOURNAL_ID = 1_900_000_004;
const ENTRY_ID = 1_900_000_004;
const LONG_AGO = new Date("2020-01-01T00:00:00Z");

describe("Journal entry writes", () => {
  let knex: Knex;
  let entries: EntriesRepository;

  before(() => {
    knex = app.get(DI_KEYS.KnexConnection);
    entries = new EntriesRepository(knex);
  });

  beforeEach(async () => {
    await knex("journals").insert({
      id: JOURNAL_ID,
      title: "Entry writes",
      archived: false,
      createdAt: LONG_AGO,
      editedAt: LONG_AGO,
    });
    await knex("journal_entries").insert({
      id: ENTRY_ID,
      journal_id: JOURNAL_ID,
      title: "Original",
      content: "Original",
      createdAt: LONG_AGO,
      editedAt: LONG_AGO,
    });
  });

  afterEach(async () => {
    await knex("journals").where("id", JOURNAL_ID).delete();
  });

  const update = {
    id: ENTRY_ID,
    journalId: JOURNAL_ID,
    title: "Changed",
    content: "Changed",
    createdAt: LONG_AGO,
    editedAt: new Date(),
  } satisfies SDBJournalEntry;

  const getTitlesAsync = (): Promise<string[]> =>
    knex("journal_entries").where("journal_id", JOURNAL_ID).orderBy("title").pluck("title");

  async function wasJournalEditedAsync(): Promise<boolean> {
    const edited = await knex("journals")
      .where("id", JOURNAL_ID)
      .andWhere("editedAt", ">", LONG_AGO)
      .first("id");
    return edited !== undefined;
  }

  const writes: [name: string, writeAsync: () => Promise<unknown>, titles: string[]][] = [
    ["adding", () => entries.addEntryAsync(JOURNAL_ID, "Added", "Added"), ["Added", "Original"]],
    ["updating", () => entries.updateEntryAsync(update), ["Changed"]],
    ["deleting", () => entries.deleteEntryAsync(ENTRY_ID), []],
  ];

  for (const [name, writeAsync, titles] of writes) {
    it(`marks the journal as edited when ${name} an entry`, async () => {
      await writeAsync();

      assert.deepEqual(await getTitlesAsync(), titles);
      assert.isTrue(await wasJournalEditedAsync());
    });
  }

  it("does nothing when the entry to delete is already gone", async () => {
    await knex("journal_entries").where("id", ENTRY_ID).delete();

    await entries.deleteEntryAsync(ENTRY_ID);

    assert.isFalse(await wasJournalEditedAsync());
  });

  describe("when the journal cannot be updated", () => {
    before(async () => {
      await knex.raw(`
        CREATE FUNCTION reject_journal_update() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'journal update rejected'; END $$`);
      await knex.raw(`
        CREATE TRIGGER reject_journal_update BEFORE UPDATE ON journals
        FOR EACH ROW WHEN (OLD.id = ${JOURNAL_ID}) EXECUTE FUNCTION reject_journal_update()`);
    });

    after(async () => {
      await knex.raw("DROP FUNCTION reject_journal_update() CASCADE");
    });

    for (const [name, writeAsync] of writes) {
      it(`keeps the entries as they were when ${name} one`, async () => {
        let thrown: unknown;
        await writeAsync().catch((error) => (thrown = error));

        assert.include((thrown as Error)?.message, "journal update rejected");
        assert.deepEqual(await getTitlesAsync(), ["Original"]);
      });
    }
  });
});
