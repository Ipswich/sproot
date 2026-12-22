import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { chooseOption, confirmDelete } from "../../../test/forms";
import {
  HERBS,
  makeJournal,
  pickTag,
  renderJournalPages,
  shownTitles,
  stubJournals,
  TREES,
} from "./journalFixtures";

const TITLES = ["Apple", "Basil", "cactus", "Dill", "Mint", "Sweet basil"];
const shown = () => shownTitles(TITLES);
const REFUSAL = { status: 503, details: ["The database is away"] };

let api: ReturnType<typeof stubJournals>;
beforeEach(() => {
  api = stubJournals();
});

async function openPage() {
  const user = renderJournalPages("/journals");
  await screen.findByText("Basil");
  return user;
}

describe("Journals", () => {
  it("shows every journal, the last edited first", async () => {
    await openPage();
    await waitFor(() =>
      expect(shown()).toEqual(["Dill", "Apple", "Basil", "cactus"]),
    );
  });

  it("says why the journals could not be loaded", async () => {
    api.fail("GET /journals", REFUSAL);
    renderJournalPages("/journals");
    expect(await screen.findByText("The database is away")).toBeVisible();
  });

  it("sorts by name and remembers it", async () => {
    const user = await openPage();
    await user.click(screen.getByRole("button", { name: "Sort" }));
    await user.click(await screen.findByRole("menuitem", { name: /Name/ }));
    await waitFor(() =>
      expect(shown()).toEqual(["Apple", "Basil", "cactus", "Dill"]),
    );
    expect(JSON.parse(localStorage.getItem("journals-sort")!)).toEqual({
      sortBy: "name",
      sortDir: "asc",
    });
  });

  it.each(["asc", "desc"])(
    "puts journals that are not archived last when sorting by that, %s",
    async (sortDir) => {
      localStorage.setItem(
        "journals-sort",
        JSON.stringify({ sortBy: "archivedAt", sortDir }),
      );
      await openPage();
      await waitFor(() => expect(shown()).toHaveLength(4));
      expect(shown()[0]).toBe("Dill");
    },
  );

  it("filters by tags and archived journals, and remembers it", async () => {
    const user = await openPage();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await pickTag(user, "Filter by tags", "Trees");
    await waitFor(() => expect(shown()).toEqual(["Apple"]));
    await user.click(await screen.findByRole("option", { name: "Archived" }));
    await waitFor(() => expect(shown()).toEqual(["Dill", "Apple"]));
    expect(JSON.parse(localStorage.getItem("journals-filters")!)).toEqual([
      "tag:2",
      "tag:-1",
    ]);
  });

  it("ignores a stored filter for a tag that is gone", async () => {
    localStorage.setItem("journals-filters", '["tag:77"]');
    await openPage();
    await waitFor(() => expect(shown()).toHaveLength(4));
  });

  it("opens a journal", async () => {
    const user = await openPage();
    await user.click(screen.getByText("Basil"));
    expect(await screen.findByText("Aphids")).toBeInTheDocument();
  });
});

describe("creating a journal", () => {
  async function fillIn() {
    const user = await openPage();
    await user.click(screen.getByRole("button", { name: "Create" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Title/), "Mint");
    await chooseOption(user, "Icon", "Plant");
    await pickTag(user, "Select tags", "Herbs");
    return { user, dialog };
  }
  const submit = (dialog: HTMLElement) =>
    within(dialog).getByRole("button", { name: "Add Journal" });

  it("sends the journal, then its tags, and shows it", async () => {
    const { user, dialog } = await fillIn();
    (api.responses["GET /journals"] as unknown[]).push({
      journal: makeJournal({ id: 9, title: "Mint" }),
      tags: [],
    });
    await user.click(submit(dialog));
    expect(await screen.findByText("Mint")).toBeInTheDocument();
    expect(api.changes()).toMatchObject([
      {
        path: "/journals",
        body: { title: "Mint", icon: "IconPlant", archived: false },
      },
      { path: "/journals/9/tags", body: { tagId: "1" } },
    ]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("stays open with the reason when it is refused", async () => {
    api.fail("POST /journals", REFUSAL);
    const { user, dialog } = await fillIn();
    await user.click(submit(dialog));
    expect(
      await within(dialog).findByText("The database is away"),
    ).toBeVisible();
    expect(within(dialog).getByLabelText(/Title/)).toHaveValue("Mint");
  });

  it("does not create it twice when a tag is refused", async () => {
    api.fail("PUT /journals/9/tags", REFUSAL);
    api.responses["PATCH /journals/9"] = {};
    const { user, dialog } = await fillIn();
    await user.click(submit(dialog));
    await within(dialog).findByText("The database is away");
    api.stopFailing("PUT /journals/9/tags");
    await user.click(submit(dialog));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      api.changes().filter(({ method }) => method === "POST"),
    ).toHaveLength(1);
  });
});

describe("editing a journal", () => {
  async function openEditor() {
    const user = renderJournalPages("/journals/1");
    const edit = async () => {
      await user.click(
        await screen.findByRole("button", { name: "Edit journal" }),
      );
      return screen.findByRole("dialog");
    };
    return { user, edit, dialog: await edit() };
  }
  const closed = () =>
    waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const title = (dialog: HTMLElement) =>
    within(dialog).getByRole("textbox", { name: "Title" });

  it("saves the values and the changed tags", async () => {
    const { user, dialog } = await openEditor();
    await user.clear(title(dialog));
    await user.type(title(dialog), " Sweet basil ");
    await pickTag(user, "Select tags", "Trees");
    await user.click(await screen.findByRole("option", { name: "Herbs" }));
    await user.click(within(dialog).getByRole("button", { name: /Update/ }));
    await closed();
    expect(api.changes()[0]).toMatchObject({
      method: "PATCH",
      path: "/journals/1",
      body: { title: "Sweet basil", archived: false },
    });
    expect(api.changes().slice(1)).toEqual([
      { method: "PUT", path: "/journals/1/tags", body: { tagId: "2" } },
      { method: "DELETE", path: "/journals/1/tags/1", body: undefined },
    ]);
  });

  it("stays open with the reason when it is refused", async () => {
    api.fail("PATCH /journals/1", REFUSAL);
    const { user, dialog } = await openEditor();
    await user.click(within(dialog).getByRole("button", { name: /Update/ }));
    expect(
      await within(dialog).findByText("The database is away"),
    ).toBeVisible();
  });

  it("forgets the changes when it is dismissed", async () => {
    const { user, dialog, edit } = await openEditor();
    await user.type(title(dialog), " and thyme");
    await pickTag(user, "Select tags", "Trees");
    await user.click(dialog.querySelector(".mantine-Modal-close")!);
    await closed();
    const reopened = await edit();
    expect(title(reopened)).toHaveValue("Basil");
    await user.click(within(reopened).getByRole("button", { name: /Update/ }));
    await closed();
    expect(api.changes()).toHaveLength(1);
  });

  it("shows the saved values each time it opens", async () => {
    const { user, dialog, edit } = await openEditor();
    await user.type(title(dialog), "!");
    api.responses["GET /journals"] = [
      { journal: makeJournal({ title: "Basil!" }), tags: [HERBS] },
    ];
    await user.click(within(dialog).getByRole("button", { name: /Update/ }));
    await closed();
    const second = await edit();
    await user.click(second.querySelector(".mantine-Modal-close")!);
    await closed();
    expect(title(await edit())).toHaveValue("Basil!");
  });

  it("only allows an archived journal to be unarchived", async () => {
    api.responses["GET /journals"] = [
      {
        journal: makeJournal({
          archived: true,
          archivedAt: "2026-01-05T12:00:00Z",
        }),
        tags: [],
      },
    ];
    const { user, dialog } = await openEditor();
    const update = within(dialog).getByRole("button", { name: /Update/ });
    expect(update).toBeDisabled();
    expect(title(dialog)).toBeDisabled();
    await user.click(within(dialog).getByTitle("Unarchive"));
    expect(title(dialog)).toBeEnabled();
    await user.click(update);
    await closed();
    expect(api.changes()).toMatchObject([{ body: { archived: false } }]);
  });

  it("goes back to the journals once deleted", async () => {
    const { user, dialog } = await openEditor();
    await confirmDelete(user, dialog);
    expect(await screen.findByText("Journal Workspace")).toBeInTheDocument();
  });

  it("stays when deleting is refused", async () => {
    api.fail("DELETE /journals/1", REFUSAL);
    const { user, dialog } = await openEditor();
    await confirmDelete(user, dialog);
    expect(
      await within(dialog).findByText("The database is away"),
    ).toBeVisible();
  });
});

describe("managing tags", () => {
  async function openTags() {
    const user = await openPage();
    await user.click(screen.getByRole("button", { name: "Manage Tags" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(within(dialog).getAllByLabelText("Tag name")).toHaveLength(2),
    );
    const tag = (index: number) =>
      within(dialog).getAllByLabelText("Tag name")[index]!;
    const save = (index: number) =>
      within(dialog).getAllByRole("button", { name: "Save tag" })[index]!;
    return { user, dialog, tag, save };
  }

  it("adds a tag", async () => {
    const { user, dialog } = await openTags();
    const add = within(dialog).getByRole("button", { name: "Add tag" });
    expect(add).toBeDisabled();
    const name = within(dialog).getByPlaceholderText("New tag");
    await user.type(name, " Fruit ");
    await user.click(add);
    await waitFor(() => expect(name).toHaveValue(""));
    expect(api.changes()).toMatchObject([
      { path: "/tags/journals", body: { name: "Fruit" } },
    ]);
  });

  it("keeps the name and says why when a tag is refused", async () => {
    api.fail("POST /tags/journals", REFUSAL);
    const { user, dialog } = await openTags();
    const name = within(dialog).getByPlaceholderText("New tag");
    await user.type(name, "Fruit");
    await user.click(within(dialog).getByRole("button", { name: "Add tag" }));
    expect(
      await within(dialog).findByText("The database is away"),
    ).toBeVisible();
    expect(name).toHaveValue("Fruit");
  });

  it("renames a tag on the journals too, without losing other edits", async () => {
    const { user, tag, save } = await openTags();
    await user.type(tag(1), " and shrubs");
    await user.type(tag(0), "!");
    const renamed = { ...HERBS, name: "Herbs!" };
    api.responses["GET /tags/journals"] = [renamed, TREES];
    api.responses["GET /journals"] = [
      { journal: makeJournal({}), tags: [renamed] },
    ];
    await user.click(save(0));
    const card = screen
      .getByText("Basil")
      .closest<HTMLElement>(".mantine-Card-root")!;
    expect(await within(card).findByText("Herbs!")).toBeInTheDocument();
    expect(api.changes()).toEqual([
      {
        method: "PATCH",
        path: "/tags/journals/1",
        body: { name: "Herbs!", color: "#ff0000" },
      },
    ]);
    expect(tag(1)).toHaveValue("Trees and shrubs");
  });

  it("removes a deleted tag from the journals", async () => {
    const { user, dialog } = await openTags();
    api.responses["GET /tags/journals"] = [TREES];
    api.responses["GET /journals"] = [{ journal: makeJournal({}), tags: [] }];
    const row = within(dialog).getAllByRole("button", { name: "Delete" })[0]!
      .parentElement!;
    await confirmDelete(user, row);
    await waitFor(() => expect(screen.queryByText("Herbs")).toBeNull());
    expect(api.changes()).toMatchObject([{ path: "/tags/journals/1" }]);
  });
});
