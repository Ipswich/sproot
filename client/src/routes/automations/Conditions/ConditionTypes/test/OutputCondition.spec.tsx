import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { chooseOption, setNumber } from "../../../../../test/forms";
import OutputCondition, { type OutputOption } from "../OutputCondition";
import { renderConditionForm } from "./conditionForms";

const NO_READING = {
  watts: null,
  volts: null,
  amps: null,
  isPartial: false,
  logTime: null,
};
const OUTPUTS: OutputOption[] = [
  { id: 3, name: "Lamp", power: null },
  { id: 4, name: "Pump", power: NO_READING },
  { id: 5, name: "Lights", power: { ...NO_READING, isPartial: true } },
];

const renderForm = () =>
  renderConditionForm("output", (props) => (
    <OutputCondition {...props} outputs={OUTPUTS} />
  ));

describe("OutputCondition", () => {
  it("saves the comparison and closes", async () => {
    const form = renderForm();
    await chooseOption(form.user, "Output", "Pump");
    await chooseOption(form.user, "Comparison", "Equal to");
    fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
    setNumber("Hold time", "5");

    await form.expectSaved({
      outputId: 4,
      operator: "equal",
      comparisonValue: 100,
      comparisonLookback: 5,
      metric: "value",
    });
  });

  it("starts with the first output, below half, without a hold time", async () => {
    await renderForm().expectSaved({
      outputId: 3,
      operator: "less",
      comparisonValue: 50,
      comparisonLookback: null,
      metric: "value",
    });
  });

  it("saves a condition on power in watts", async () => {
    const form = renderForm();
    await chooseOption(form.user, "Output", "Pump");
    await form.user.click(screen.getByRole("radio", { name: "Power" }));
    expect(screen.queryByRole("slider")).toBeNull();
    setNumber("Target value", "7.5");
    setNumber("Hold time", "2");

    await form.expectSaved({
      outputId: 4,
      operator: "less",
      comparisonValue: 7.5,
      comparisonLookback: 2,
      metric: "watts",
    });
  });

  it("saves numbers typed with extra zeros as numbers", async () => {
    const form = renderForm();
    await chooseOption(form.user, "Output", "Pump");
    await form.user.click(screen.getByRole("radio", { name: "Power" }));
    setNumber("Target value", "7.50");
    setNumber("Hold time", "05");

    await form.expectSaved(
      {
        outputId: 4,
        operator: "less",
        comparisonValue: 7.5,
        comparisonLookback: 5,
        metric: "watts",
      },
      () => form.saveWithEnter("Hold time"),
    );
  });

  it("compares the level again for an output without a meter", async () => {
    const form = renderForm();
    expect(screen.queryByRole("radio", { name: "Power" })).toBeNull();
    await chooseOption(form.user, "Output", "Pump");
    await form.user.click(screen.getByRole("radio", { name: "Power" }));
    await chooseOption(form.user, "Output", "Lamp");
    expect(screen.queryByRole("radio", { name: "Power" })).toBeNull();

    await form.expectSaved({
      outputId: 3,
      operator: "less",
      comparisonValue: 50,
      comparisonLookback: null,
      metric: "value",
    });
  });

  it("marks the power of a group that is only partly metered", async () => {
    const { user } = renderForm();
    await chooseOption(user, "Output", "Lights");
    expect(screen.queryByText("Partial")).toBeNull();
    await user.click(screen.getByRole("radio", { name: "Power" }));

    expect(screen.getByText("Partial")).toBeVisible();
  });

  it("stays open and shows why when saving fails", async () => {
    await renderForm().expectFailureShown();
  });
});
