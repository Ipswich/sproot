import { assert } from "chai";
import { TagNameTakenError, toTagNameTakenError } from "../TagNameTakenError";

describe("toTagNameTakenError", () => {
  const databaseError = (code: string, constraint?: string) =>
    Object.assign(new Error("DB Error"), { code, constraint });

  for (const constraint of ["journal_tags_name_unique", "journal_entry_tags_name_unique"]) {
    it(`converts a violation of ${constraint}`, () => {
      const error = toTagNameTakenError(databaseError("23505", constraint), "Ferns");

      assert.instanceOf(error, TagNameTakenError);
      assert.equal(error.message, "The tag name Ferns is already in use.");
    });
  }

  for (const { name, error } of [
    { name: "a duplicate id", error: databaseError("23505", "journal_tags_pkey") },
    { name: "another database error", error: databaseError("40P01") },
    { name: "a failed connection", error: new Error("connect ECONNREFUSED") },
  ]) {
    it(`returns ${name} unchanged`, () => {
      assert.strictEqual(toTagNameTakenError(error, "Ferns"), error);
    });
  }
});
