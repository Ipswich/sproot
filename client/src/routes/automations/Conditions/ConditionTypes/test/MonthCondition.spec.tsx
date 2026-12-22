import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MonthCondition from "../MonthCondition";
import { renderConditionForm } from "./conditionForms";

const ALL_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const renderForm = () =>
  renderConditionForm("month", (props) => <MonthCondition {...props} />);

describe("MonthCondition", () => {
  it.each([
    [["Jan"], 1],
    [["Jun", "Jul", "Aug"], 224],
    [["Dec"], 2048],
    [ALL_MONTHS, 4095],
  ])("saves %j as the bitmask %i and closes", async (chosen, months) => {
    const form = renderForm();
    for (const month of chosen) {
      await form.user.click(screen.getByLabelText(month));
    }

    await form.expectSaved({ months });
  });

  it("cannot be saved until a month is chosen", () => {
    renderForm();
    expect(
      screen.getByRole("button", { name: "Save Condition" }),
    ).toBeDisabled();
  });

  it("stays open and shows why when saving fails", async () => {
    const form = renderForm();
    await form.user.click(screen.getByLabelText("Jan"));

    await form.expectFailureShown();
  });
});
