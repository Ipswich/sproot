import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { chooseOption } from "../../../../../test/forms";
import DateRangeCondition from "../DateRangeCondition";
import { renderConditionForm } from "./conditionForms";

const renderForm = () =>
  renderConditionForm("date-range", (props) => (
    <DateRangeCondition {...props} />
  ));

async function fillIn({ user }: ReturnType<typeof renderForm>) {
  await chooseOption(user, "Start Month", "October");
  await chooseOption(user, "Start Date", "31st");
  await chooseOption(user, "End Month", "March");
  await chooseOption(user, "End Date", "2nd");
}

describe("DateRangeCondition", () => {
  it("saves the range and closes", async () => {
    const form = renderForm();
    await fillIn(form);

    await form.expectSaved({
      startMonth: 10,
      startDate: 31,
      endMonth: 3,
      endDate: 2,
    });
  });

  it("cannot be saved until every field is filled in", async () => {
    const { user } = renderForm();
    await chooseOption(user, "Start Month", "October");
    await chooseOption(user, "Start Date", "31st");
    await chooseOption(user, "End Month", "March");

    expect(
      screen.getByRole("button", { name: "Save Condition" }),
    ).toBeDisabled();
  });

  it("moves the day back when the new month is shorter", async () => {
    const form = renderForm();
    await fillIn(form);
    await chooseOption(form.user, "Start Month", "February");

    await form.expectSaved({
      startMonth: 2,
      startDate: 29,
      endMonth: 3,
      endDate: 2,
    });
  });

  it("offers only the days the month has", async () => {
    const { user } = renderForm();
    await chooseOption(user, "End Month", "April");
    await user.click(screen.getByRole("combobox", { name: "End Date" }));

    expect(await screen.findAllByRole("option")).toHaveLength(30);
  });

  it("stays open and shows why when saving fails", async () => {
    const form = renderForm();
    await fillIn(form);

    await form.expectFailureShown();
  });
});
