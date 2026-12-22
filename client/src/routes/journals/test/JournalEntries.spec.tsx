import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmDelete } from "../../../test/forms";
import {
  makeEntry,
  makeJournal,
  pickTag,
  renderJournalPages,
  shownTitles,
  stubJournals,
  WATER,
} from "./journalFixtures";

const shown = () => shownTitles(["Sown", "Aphids", "Untitled", "Sown again"]);
const REFUSAL = { status: 503, details: ["The database is away"] };

let api: ReturnType<typeof stubJournals>;
beforeEach(() => {
  api = stubJournals();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 20, 12) });
});
afterEach(() => {
  vi.useRealTimers();
});

const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

describe("JournalEntries", () => {
  async function openPage() {
    const user = renderJournalPages("/journals/1");
    await screen.findByText("Sown");
    return user;
  }

  it("shows the journal with its entries, the newest first", async () => {
    await openPage();
    expect(screen.getByText("Basil")).toBeInTheDocument();
    expect(screen.getByText("Herbs")).toBeInTheDocument();
    expect(shown()).toEqual(["Untitled", "Sown", "Aphids"]);
  });

  it("says why the entries could not be loaded", async () => {
    api.fail("GET /journals/1/entries", REFUSAL);
    renderJournalPages("/journals/1");
    expect(await screen.findByText("The database is away")).toBeVisible();
  });

  it("says when there is no such journal", async () => {
    renderJournalPages("/journals/99");
    expect(
      await screen.findByText(/journal (not found|selected)/i),
    ).toBeVisible();
  });

  it("filters by tags", async () => {
    const user = await openPage();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await pickTag(user, "Filter by tags", "Pests");
    await waitFor(() => expect(shown()).toEqual(["Aphids"]));
    expect(screen.queryByRole("option", { name: "Archived" })).toBeNull();
  });

  it("filters by date, in any year when asked", async () => {
    const user = await openPage();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await user.click(
      await screen.findByRole("button", { name: "Filter by date range" }),
    );
    for (let month = 0; month < 3; month++) {
      await user.click(
        document.querySelector<HTMLElement>('[data-direction="previous"]')!,
      );
    }
    await user.click(await screen.findByText("Ignore Year"));
    for (const name of ["9 March 2026", "15 March 2026"]) {
      await user.click(await screen.findByRole("button", { name }));
    }
    await waitFor(() => expect(shown()).toEqual(["Sown", "Aphids"]));
    expect(screen.getByText("Mar 9 – Mar 15")).toBeInTheDocument();
  });

  it("adds an entry with its tags", async () => {
    const user = await openPage();
    await user.click(screen.getByRole("button", { name: "Add" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Content/), "It grew");
    await pickTag(user, "Select tags", "Water");
    (api.responses["GET /journals/1/entries"] as unknown[]).push({
      entry: makeEntry({ id: 13, title: "Sown again" }),
      tags: [WATER],
    });
    await user.click(within(dialog).getByRole("button", { name: "Add Entry" }));
    await closed();
    expect(await screen.findByText("Sown again")).toBeInTheDocument();
    expect(api.changes()).toMatchObject([
      { path: "/journals/1/entries", body: { content: "It grew" } },
      { path: "/entries/13/tags", body: { tagId: "5" } },
    ]);
    expect(api.changes()).toHaveLength(2);
  });

  it("keeps a refused entry in the dialog", async () => {
    api.fail("POST /journals/1/entries", REFUSAL);
    const user = await openPage();
    await user.click(screen.getByRole("button", { name: "Add" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Content/), "It grew");
    await user.click(within(dialog).getByRole("button", { name: "Add Entry" }));
    expect(
      await within(dialog).findByText("The database is away"),
    ).toBeVisible();
    expect(within(dialog).getByLabelText(/Content/)).toHaveValue("It grew");
  });
});

describe("JournalEntryView", () => {
  async function openEditor() {
    const user = renderJournalPages("/journals/1/entries/10");
    await screen.findByText("Sown in rows");
    await user.click(screen.getByRole("button", { name: "Edit" }));
    return { user, dialog: await screen.findByRole("dialog") };
  }
  const update = (dialog: HTMLElement) =>
    within(dialog).getByRole("button", { name: "Update Entry" });

  it("shows the entry and leads back to its journal", async () => {
    const user = renderJournalPages("/journals/1/entries/10");
    expect(await screen.findByText("Sown in rows")).toBeInTheDocument();
    expect(screen.getByText("Water")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Basil" }));
    expect(await screen.findByText("Aphids")).toBeInTheDocument();
  });

  it("says why the entry could not be loaded", async () => {
    api.fail("GET /entries/10", REFUSAL);
    renderJournalPages("/journals/1/entries/10");
    expect(await screen.findByText("The database is away")).toBeVisible();
  });

  it("saves the entry and its changed tags", async () => {
    const { user, dialog } = await openEditor();
    await user.type(within(dialog).getByLabelText(/Content/), "!");
    await pickTag(user, "Select tags", "Water");
    api.responses["GET /entries/10"] = [
      { entry: makeEntry({ content: "Sown in rows!" }), tags: [] },
    ];
    await user.click(update(dialog));
    await closed();
    expect(await screen.findByText("Sown in rows!")).toBeInTheDocument();
    expect(api.changes()).toMatchObject([
      {
        path: "/entries/10",
        body: { title: "Sown", content: "Sown in rows!" },
      },
      { method: "DELETE", path: "/entries/10/tags/5" },
    ]);
  });

  it("can remove the title", async () => {
    const { user, dialog } = await openEditor();
    await user.clear(within(dialog).getByLabelText(/Title/));
    await user.click(update(dialog));
    await closed();
    expect(api.changes()).toMatchObject([{ body: { title: null } }]);
  });

  it("stays open with the reason when it is refused", async () => {
    api.fail("PATCH /entries/10", REFUSAL);
    const { user, dialog } = await openEditor();
    await user.type(within(dialog).getByLabelText(/Content/), "!");
    await user.click(update(dialog));
    expect(
      await within(dialog).findByText("The database is away"),
    ).toBeVisible();
    expect(within(dialog).getByLabelText(/Content/)).toHaveValue(
      "Sown in rows!",
    );
  });

  it("goes back to the journal once deleted", async () => {
    const { user, dialog } = await openEditor();
    await confirmDelete(user, dialog);
    expect(await screen.findByText("Aphids")).toBeInTheDocument();
  });

  it("stays when deleting is refused", async () => {
    api.fail("DELETE /entries/10", REFUSAL);
    const { user, dialog } = await openEditor();
    await confirmDelete(user, dialog);
    expect(
      await within(dialog).findByText("The database is away"),
    ).toBeVisible();
  });

  it("shows a journal without a title in the address of its entry", async () => {
    api.responses["GET /journals"] = [
      { journal: makeJournal({ id: 2 }), tags: [] },
    ];
    renderJournalPages("/journals/1/entries/10");
    expect(await screen.findByText("Journals")).toBeInTheDocument();
  });
});
