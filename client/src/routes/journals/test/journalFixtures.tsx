import type { IAuthenticationSession } from "@sproot/common/authentication/IUser";
import type { SDBJournal } from "@sproot/common/database/SDBJournal";
import type { SDBJournalEntry } from "@sproot/common/database/SDBJournalEntry";
import { screen } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { Navigate, Route, Routes } from "react-router-dom";
import { stubApi } from "../../../test/api";
import { renderWithProviders } from "../../../test/render";
import JournalEntries from "../entries/JournalEntries";
import JournalEntryView from "../entries/JournalEntryView";
import Journals from "../Journals";

export const HERBS = { id: 1, name: "Herbs", color: "#ff0000" };
export const TREES = { id: 2, name: "Trees", color: "#00ff00" };
export const WATER = { id: 5, name: "Water", color: "#0000ff" };
export const PESTS = { id: 6, name: "Pests", color: "#ff00ff" };

export const makeJournal = (values: Partial<SDBJournal>): SDBJournal => ({
  id: 1,
  title: "Basil",
  description: null,
  archived: false,
  icon: "IconLeaf",
  color: "#112233",
  createdAt: "2026-01-01T12:00:00Z",
  editedAt: "2026-01-01T12:00:00Z",
  archivedAt: null,
  ...values,
});

export const makeEntry = (
  values: Partial<SDBJournalEntry>,
): SDBJournalEntry => ({
  id: 10,
  journalId: 1,
  title: "Sown",
  content: undefined,
  createdAt: "2026-03-10T12:00:00Z",
  editedAt: "2026-03-10T12:00:00Z",
  ...values,
});

export function stubJournals() {
  const responses: Record<string, unknown> = {
    "GET /journals": [
      {
        journal: makeJournal({ editedAt: "2026-01-02T12:00:00Z" }),
        tags: [HERBS],
      },
      {
        journal: makeJournal({
          id: 2,
          title: "Apple",
          editedAt: "2026-01-03T12:00:00Z",
        }),
        tags: [TREES],
      },
      { journal: makeJournal({ id: 3, title: "cactus" }), tags: [] },
      {
        journal: makeJournal({
          id: 4,
          title: "Dill",
          archived: true,
          archivedAt: "2026-01-05T12:00:00Z",
          editedAt: "2026-01-04T12:00:00Z",
        }),
        tags: [],
      },
    ],
    "GET /tags/journals": [HERBS, TREES],
    "GET /tags/entries": [WATER, PESTS],
    "GET /journals/1/entries": [
      { entry: makeEntry({}), tags: [WATER] },
      {
        entry: makeEntry({
          id: 11,
          title: "Aphids",
          createdAt: "2025-03-12T12:00:00Z",
        }),
        tags: [PESTS],
      },
      {
        entry: makeEntry({
          id: 12,
          title: null,
          createdAt: "2026-06-01T12:00:00Z",
        }),
        tags: [],
      },
    ],
    "GET /entries/10": [
      { entry: makeEntry({ content: "Sown in rows" }), tags: [WATER] },
    ],
    "POST /journals": makeJournal({ id: 9, title: "Mint" }),
    "PATCH /journals/1": {},
    "DELETE /journals/1": "Deleted",
    "PUT /journals/1/tags": "Added",
    "PUT /journals/9/tags": "Added",
    "DELETE /journals/1/tags/1": "Removed",
    "POST /journals/1/entries": makeEntry({ id: 13 }),
    "PATCH /entries/10": {},
    "DELETE /entries/10": "Deleted",
    "PUT /entries/10/tags": "Added",
    "PUT /entries/13/tags": "Added",
    "DELETE /entries/10/tags/5": "Removed",
    "POST /tags/journals": {},
    "PATCH /tags/journals/1": {},
    "PATCH /tags/journals/2": {},
    "DELETE /tags/journals/1": "Deleted",
  };
  return { ...stubApi(responses), responses };
}

export function renderJournalPages(
  address: string,
  session?: IAuthenticationSession,
): UserEvent {
  renderWithProviders(
    <Routes>
      <Route path="/" element={<Navigate to={address} />} />
      <Route path="/journals" element={<Journals />} />
      <Route path="/journals/:journalId" element={<JournalEntries />} />
      <Route
        path="/journals/:journalId/entries/:entryId"
        element={<JournalEntryView />}
      />
    </Routes>,
    session,
  );
  return userEvent.setup();
}

/** The titles among these that are on the page, in the order they are shown. */
export function shownTitles(titles: string[]): string[] {
  return screen
    .queryAllByText((text) => titles.includes(text))
    .map(({ textContent }) => textContent ?? "");
}

export async function pickTag(
  user: UserEvent,
  placeholder: string,
  name: string,
) {
  await user.click(screen.getByPlaceholderText(placeholder));
  await user.click(await screen.findByRole("option", { name }));
}
