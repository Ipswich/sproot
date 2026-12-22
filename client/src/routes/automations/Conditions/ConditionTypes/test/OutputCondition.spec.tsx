import { fireEvent, screen } from "@testing-library/react";
import { describe, it } from "vitest";
import { chooseOption, setNumber } from "../../../../../test/forms";
import OutputCondition from "../OutputCondition";
import { renderConditionForm } from "./conditionForms";

const OUTPUTS = [
  { id: 3, name: "Lamp" },
  { id: 4, name: "Pump" },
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
      outputId: "4",
      operator: "equal",
      comparisonValue: 100,
      comparisonLookback: 5,
    });
  });

  it("starts with the first output, below half, without a hold time", async () => {
    await renderForm().expectSaved({
      outputId: "3",
      operator: "less",
      comparisonValue: 50,
      comparisonLookback: null,
    });
  });

  it("stays open and shows why when saving fails", async () => {
    await renderForm().expectFailureShown();
  });
});
