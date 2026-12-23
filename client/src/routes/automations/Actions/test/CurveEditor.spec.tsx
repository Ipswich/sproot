import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../../test/render";
import CurveEditor from "../CurveEditor";
import { presetPoints, toCurve } from "../outputLevelForm";

function renderEditor({ isPwm = true, timeoutSeconds = 0 } = {}) {
  let points = presetPoints("ramp", 60);
  function Harness() {
    const [value, setValue] = useState(points);
    points = value;
    return (
      <CurveEditor
        points={value}
        onChange={setValue}
        isPwm={isPwm}
        timeoutSeconds={timeoutSeconds}
      />
    );
  }
  renderWithProviders(<Harness />);
  const row = (number: number) =>
    within(screen.getByRole("group", { name: `Point ${number}` }));
  return {
    user: userEvent.setup(),
    row,
    setTime: (number: number, value: string) =>
      fireEvent.change(row(number).getByLabelText("At"), { target: { value } }),
    setLevel: (number: number, value: string) =>
      fireEvent.change(row(number).getByRole("textbox", { name: "Level" }), {
        target: { value },
      }),
    curve: () =>
      toCurve(points)?.points.map(({ time, level, transition }) => [
        time,
        level,
        transition,
      ]),
  };
}

describe("CurveEditor", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("changes a point's time, level and transition", async () => {
    const { user, row, setTime, setLevel, curve } = renderEditor();
    setTime(1, "07:30");
    setLevel(1, "15");
    await user.click(
      row(1).getByRole("combobox", { name: "Until the next point" }),
    );
    await user.click(
      await screen.findByRole("option", { name: "Hold, then jump" }),
    );

    expect(curve()).toEqual([
      ["07:30", 15, "step"],
      ["12:00", 60, "linear"],
      ["18:00", 0, "step"],
    ]);
  });

  it("adds and removes points, but keeps at least two", async () => {
    const { user, curve } = renderEditor();
    await user.click(screen.getByRole("button", { name: "Add point" }));
    expect(curve()).toHaveLength(4);

    await user.click(screen.getByRole("button", { name: "Remove point 1" }));
    await user.click(screen.getByRole("button", { name: "Remove point 1" }));
    expect(curve()).toEqual([
      ["12:00", 60, "linear"],
      ["18:00", 0, "step"],
    ]);
    expect(
      screen.getByRole("button", { name: "Remove point 1" }),
    ).toBeDisabled();
  });

  it("starts from a preset at the current peak", async () => {
    const { user, curve } = renderEditor();
    await user.click(screen.getByRole("button", { name: "Half sine" }));

    expect(curve()).toEqual([
      ["06:00", 0, "easeOut"],
      ["12:00", 60, "easeIn"],
      ["18:00", 0, "step"],
    ]);
  });

  it("explains a mistake and leaves the preview out until it is fixed", () => {
    const { setTime, setLevel } = renderEditor();
    setTime(2, "06:00");
    setLevel(3, "");

    expect(screen.getByText("Already used")).toBeVisible();
    expect(screen.getByText("Enter a level")).toBeVisible();
    expect(screen.queryByText(/^Now, at/)).toBeNull();
    expect(screen.getByRole("button", { name: "Add point" })).toBeDisabled();

    setTime(2, "12:00");
    setLevel(3, "0");
    expect(screen.getByText(/^Now, at/)).toBeVisible();
  });

  it.each([
    [true, "Now, at 9:00AM: 30%"],
    [false, "Now, at 9:00AM: On"],
  ])("shows the current value when PWM is %j", (isPwm, text) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 4, 10, 9, 0) });
    renderEditor({ isPwm });
    expect(screen.getByText(text)).toBeVisible();
  });

  it("mentions the steps only when the automation timeout causes them", () => {
    renderEditor({ timeoutSeconds: 600 });
    expect(screen.getByText(/moves in steps/)).toBeVisible();
  });
});
