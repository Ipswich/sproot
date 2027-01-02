import { assert } from "chai";
import { SDBJournalEntry } from "@sproot/common/database/SDBJournalEntry";
import { toJournalEntryResponse, toJournalEntryWithTagsResponse } from "../toJournalEntryResponse";

describe("toJournalEntryResponse", () => {
  const entry: SDBJournalEntry = {
    id: 1,
    journalId: 2,
    title: null,
    content: "Watered",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    editedAt: new Date("2026-01-02T00:00:00.000Z"),
  };

  const response = {
    ...entry,
    createdAt: "2026-01-01T00:00:00.000Z",
    editedAt: "2026-01-02T00:00:00.000Z",
  };

  it("sends every field of the entry, with its times as UTC text", () => {
    assert.deepEqual<object>(toJournalEntryResponse(entry), response);
  });

  it("keeps empty content, and leaves out content that was not read", () => {
    assert.equal(toJournalEntryResponse({ ...entry, content: "" }).content, "");
    assert.notProperty(toJournalEntryResponse({ ...entry, content: undefined }), "content");
  });

  it("leaves out properties that are not part of the API, of the entry and its tags", () => {
    const tag = { id: 3, name: "Watering", color: null };
    assert.deepEqual<object>(
      toJournalEntryWithTagsResponse({
        entry: { ...entry, internal: true } as SDBJournalEntry,
        tags: [{ ...tag, internal: true } as typeof tag],
      }),
      { entry: response, tags: [tag] },
    );
  });
});
