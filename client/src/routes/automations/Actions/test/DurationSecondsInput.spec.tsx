import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { chooseOption, setNumber } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import DurationSecondsInput from "../DurationSecondsInput";

function renderInput(initial: number, limits = {}) {
  const result = { seconds: initial };
  function Wrapper() {
    const [seconds, setSeconds] = useState(initial);
    result.seconds = seconds;
    return (
      <DurationSecondsInput
        label="Wait"
        value={seconds}
        onChange={setSeconds}
        maxSeconds={86400}
        {...limits}
      />
    );
  }
  renderWithProviders(<Wrapper />);
  return result;
}

const shownNumber = () => screen.getByRole("textbox", { name: "Wait" });
const shownUnit = () => screen.getByRole("combobox", { name: "Wait unit" });

describe("DurationSecondsInput", () => {
  it.each([
    [0, "0", "seconds"],
    [45, "45", "seconds"],
    [90, "90", "seconds"],
    [300, "5", "minutes"],
    [7200, "2", "hours"],
  ])("shows %i seconds as %s %s", (seconds, number, unit) => {
    renderInput(seconds);
    expect(shownNumber()).toHaveValue(number);
    expect(shownUnit()).toHaveValue(unit);
  });

  it("reads the number in the chosen unit", () => {
    const result = renderInput(300);
    setNumber("Wait", "12");
    expect(result.seconds).toBe(720);
  });

  it("keeps the number when the unit changes", async () => {
    const result = renderInput(300);
    await chooseOption(userEvent.setup(), "Wait unit", "hours");
    expect(result.seconds).toBe(18000);
    expect(shownNumber()).toHaveValue("5");
  });

  it("stays within its limits", async () => {
    const result = renderInput(300, { minSeconds: 60, maxSeconds: 3600 });
    setNumber("Wait", "600");
    expect(result.seconds).toBe(3600);

    setNumber("Wait", "5");
    await chooseOption(userEvent.setup(), "Wait unit", "seconds");
    expect(result.seconds).toBe(60);
  });

  it("stays within its maximum when the unit changes", async () => {
    const result = renderInput(300, { maxSeconds: 3600 });
    await chooseOption(userEvent.setup(), "Wait unit", "hours");
    expect(result.seconds).toBe(3600);
  });

  it("keeps the last duration while the field is empty", () => {
    const result = renderInput(300);
    setNumber("Wait", "");
    expect(result.seconds).toBe(300);
  });
});
