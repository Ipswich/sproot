import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { stubApi } from "../../../test/api";
import { renderWithProviders } from "../../../test/render";
import { testOutput } from "../Actions/test/outputs";
import Automations from "../Automations";

const automation = (id: number, name: string, state: object) => ({
  id,
  name,
  operator: "or",
  enabled: true,
  triggered: false,
  ...state,
});
const AUTOMATIONS = [
  automation(1, "Water", { triggered: true }),
  automation(2, "fan", {}),
  automation(3, "Lights", { triggered: true }),
  automation(4, "Heat", { enabled: false, triggered: true }),
];
const OUTPUTS = {
  "3": testOutput({
    id: 3,
    name: "Lamp",
    activeConflict: {
      precedence: "Normal",
      actions: [
        { automationId: 3, automationName: "Lights", value: 100 },
        { automationId: 2, automationName: "fan", value: 0 },
        { automationId: 4, automationName: "Heat", value: 0 },
      ],
    },
  }),
};

async function renderList() {
  stubApi({ "GET /automations": AUTOMATIONS, "GET /outputs": OUTPUTS });
  renderWithProviders(<Automations />);
  await screen.findByText("Conflict");
  return userEvent.setup();
}

const rows = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .slice(0, 2)
        .map((cell) => cell.textContent)
        .join(" "),
    );

async function sortBy(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await user.click(screen.getByRole("button", { name: "Sort" }));
  await user.click(await screen.findByRole("menuitem", { name }));
}

describe("Automations", () => {
  it("lists automations by name with their status", async () => {
    await renderList();
    expect(rows()).toEqual([
      "Idle fan",
      "Disabled Heat",
      "Conflict Lights",
      "Triggered Water",
    ]);
  });

  it("sorts by status with the most urgent first, then the other way", async () => {
    const user = await renderList();
    await sortBy(user, /^Status/);
    expect(rows()).toEqual([
      "Conflict Lights",
      "Triggered Water",
      "Idle fan",
      "Disabled Heat",
    ]);

    await sortBy(user, /^Status/);
    expect(rows()[0]).toBe("Disabled Heat");
  });

  it("sorts by creation with the newest first", async () => {
    const user = await renderList();
    await sortBy(user, /^Create Date/);
    expect(rows().map((row) => row.split(" ")[1])).toEqual([
      "Heat",
      "Lights",
      "fan",
      "Water",
    ]);
  });

  it("opens an automation to look at, to edit, or to add", async () => {
    const user = await renderList();
    await user.click(screen.getByText("Lights"));
    expect(await screen.findByText("Automation Details")).toBeVisible();
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "Edit Lights" }));
    expect(
      await screen.findByRole("textbox", { name: "Automation name" }),
    ).toHaveValue("Lights");
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "Add Automation" }));
    expect(
      await screen.findByRole("textbox", { name: "Automation name" }),
    ).toHaveValue("");
  });
});
