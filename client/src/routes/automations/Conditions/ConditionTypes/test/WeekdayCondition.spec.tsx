import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import WeekdayCondition from "../WeekdayCondition";
import { renderConditionForm } from "./conditionForms";

const renderForm = () =>
  renderConditionForm("weekday", (props) => <WeekdayCondition {...props} />);

describe("WeekdayCondition", () => {
  it.each([
    [["Sun"], 1],
    [["Mon", "Wed", "Fri"], 42],
    [["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], 127],
  ])("saves %j as the bitmask %i and closes", async (days, weekdays) => {
    const form = renderForm();
    for (const day of days) {
      await form.user.click(screen.getByLabelText(day));
    }

    await form.expectSaved({ weekdays });
  });

  it("cannot be saved until a day is chosen", async () => {
    const { user } = renderForm();
    const save = screen.getByRole("button", { name: "Save Condition" });
    expect(save).toBeDisabled();

    await user.click(screen.getByLabelText("Tue"));
    expect(save).toBeEnabled();

    await user.click(screen.getByLabelText("Tue"));
    expect(save).toBeDisabled();
  });

  it("stays open and shows why when saving fails", async () => {
    const form = renderForm();
    await form.user.click(screen.getByLabelText("Tue"));

    await form.expectFailureShown();
    expect(screen.getByLabelText("Tue")).toBeChecked();
  });
});
