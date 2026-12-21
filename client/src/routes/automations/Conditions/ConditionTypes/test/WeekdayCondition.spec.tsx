import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../../../test/render";
import WeekdayCondition from "../WeekdayCondition";

const AUTOMATION_ID = 7;

describe("WeekdayCondition", () => {
  const fetchStub = vi.fn<typeof fetch>();
  const closeForm = vi.fn();

  beforeEach(() => {
    fetchStub.mockReset();
    closeForm.mockReset();
    fetchStub.mockImplementation(async () =>
      Response.json({ content: { data: {} } }),
    );
    vi.stubGlobal("fetch", fetchStub);

    renderWithProviders(
      <WeekdayCondition
        automationId={AUTOMATION_ID}
        groupType="allOf"
        toggleAddNewCondition={closeForm}
      />,
    );
  });

  function postedConditions() {
    return fetchStub.mock.calls
      .filter(([, init]) => init?.method === "POST")
      .map(([url, init]) => ({
        path: new URL(String(url)).pathname,
        body: JSON.parse(String(init?.body)) as unknown,
      }));
  }

  it.each([
    [["Sun"], 1],
    [["Mon", "Wed", "Fri"], 42],
    [["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], 127],
  ])("saves %j as the bitmask %i and closes", async (days, weekdays) => {
    const user = userEvent.setup();
    for (const day of days) {
      await user.click(screen.getByLabelText(day));
    }
    await user.click(screen.getByRole("button", { name: "Save Condition" }));

    await waitFor(() => expect(closeForm).toHaveBeenCalledTimes(1));
    expect(postedConditions()).toEqual([
      {
        path: `/api/v2/automations/${AUTOMATION_ID}/conditions/weekday`,
        body: { groupType: "allOf", weekdays },
      },
    ]);
  });

  it("cannot be saved until a day is chosen", async () => {
    const user = userEvent.setup();
    const save = screen.getByRole("button", { name: "Save Condition" });
    expect(save).toBeDisabled();

    await user.click(screen.getByLabelText("Tue"));
    expect(save).toBeEnabled();

    await user.click(screen.getByLabelText("Tue"));
    expect(save).toBeDisabled();
  });
});
