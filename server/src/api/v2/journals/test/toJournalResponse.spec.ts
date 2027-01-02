import { assert } from "chai";
import { SDBJournal } from "@sproot/common/database/SDBJournal";
import { toJournalResponse, toJournalWithTagsResponse } from "../toJournalResponse";

describe("toJournalResponse", () => {
  const journal: SDBJournal = {
    id: 1,
    title: "Fern",
    description: "Care",
    archived: true,
    icon: "leaf",
    color: "#00ff00",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    editedAt: new Date("2026-01-02T00:00:00.000Z"),
    archivedAt: new Date("2026-01-03T00:00:00.000Z"),
  };

  const response = {
    ...journal,
    createdAt: "2026-01-01T00:00:00.000Z",
    editedAt: "2026-01-02T00:00:00.000Z",
    archivedAt: "2026-01-03T00:00:00.000Z",
  };

  it("sends every field of the journal, with its times as UTC text", () => {
    assert.deepEqual(toJournalResponse(journal), response);
  });

  it("sends null for fields that are not set", () => {
    const unset = { description: null, icon: null, color: null, archivedAt: null };
    assert.deepEqual(toJournalResponse({ ...journal, ...unset }), { ...response, ...unset });
  });

  it("leaves out properties that are not part of the API, of the journal and its tags", () => {
    const tag = { id: 2, name: "Shade", color: "#0000ff" };
    assert.deepEqual<object>(
      toJournalWithTagsResponse({
        journal: { ...journal, internal: true } as SDBJournal,
        tags: [{ ...tag, internal: true } as typeof tag],
      }),
      { journal: response, tags: [tag] },
    );
  });
});
