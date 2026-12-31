import { assert } from "chai";
import { toJournalTagResponse } from "../toJournalTagResponse";

describe("toJournalTagResponse", () => {
  it("sends the tag without properties that are not part of the API", () => {
    const row = { id: 1, name: "Watering", color: null, internal: true };
    assert.deepEqual(toJournalTagResponse(row), { id: 1, name: "Watering", color: null });
  });
});
