import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { setNumber } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import CycleEditor from "../CycleEditor";
import { defaultLevel, toCycle, type CycleValues } from "../outputLevelForm";

function renderEditor({ isPwm = true, timeoutSeconds = 0 } = {}) {
  let cycle: CycleValues = defaultLevel(isPwm).cycle;
  function Harness() {
    const [value, setValue] = useState(cycle);
    cycle = value;
    const [range, setRange] = useState(defaultLevel(isPwm).range);
    const [variation, setVariation] = useState(defaultLevel(isPwm).variation);
    return (
      <CycleEditor
        cycle={value}
        onChange={setValue}
        range={range}
        onRangeChange={setRange}
        variation={variation}
        onVariationChange={setVariation}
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
    setPlace: (number: number, value: string) =>
      fireEvent.change(row(number).getByRole("textbox", { name: "At" }), {
        target: { value },
      }),
    curve: () => toCycle(cycle),
    places: () => toCycle(cycle)?.points.map(({ atSeconds }) => atSeconds),
  };
}

describe("CycleEditor", () => {
  it("starts with a wave every 10 minutes, and shows it", () => {
    const { curve } = renderEditor();
    expect(curve()).toEqual({
      input: "cycle",
      everySeconds: 600,
      points: [
        { atSeconds: 0, level: 0, transition: "smooth" },
        { atSeconds: 300, level: 100, transition: "smooth" },
      ],
    });
    expect(screen.getByText(/^Now, at/)).toBeVisible();
  });

  it("keeps the shape while the length is typed", () => {
    const { places } = renderEditor();
    for (const length of ["1", "15", "150"]) {
      setNumber("Repeats every", length);
    }
    expect(places()).toEqual([0, 4500]);
  });

  it("takes parts of a minute in a long cycle, and seconds in a short one", () => {
    const { row, setPlace, places } = renderEditor();
    setPlace(2, "2.5");
    expect(places()).toEqual([0, 150]);
    fireEvent.blur(row(2).getByRole("textbox", { name: "At" }));
    expect(row(2).getByRole("textbox", { name: "At" })).toHaveValue("2.5 min");

    setNumber("Repeats every", "1");
    expect(row(2).getByRole("textbox", { name: "At" })).toHaveValue("15 sec");
    setPlace(2, "20");
    expect(places()).toEqual([0, 20]);
  });

  it("adds a point in the longest gap, and removes one", async () => {
    const { user, places } = renderEditor();
    await user.click(screen.getByRole("button", { name: "Add point" }));
    expect(places()).toEqual([0, 150, 300]);
    await user.click(screen.getByRole("button", { name: "Remove point 1" }));
    expect(places()).toEqual([150, 300]);
    expect(
      screen.getByRole("button", { name: "Remove point 1" }),
    ).toBeDisabled();
  });

  it("starts over from a square, at the same peak", async () => {
    const { user, row, curve } = renderEditor();
    fireEvent.change(row(2).getByRole("textbox", { name: "Level" }), {
      target: { value: "70" },
    });
    await user.click(screen.getByRole("button", { name: "Square" }));
    expect(curve()?.points).toEqual([
      { atSeconds: 0, level: 70, transition: "step" },
      { atSeconds: 300, level: 35, transition: "step" },
    ]);
    expect(screen.queryByText(/^This only switches the output/)).toBeNull();
  });

  it.each([
    ["Wave", ["smooth", "smooth"], 300],
    ["Triangle", ["linear", "linear"], 300],
    ["Sawtooth", ["linear", "step"], 570],
  ])("starts over from a %s", async (name, transitions, peakAt) => {
    const { user, curve } = renderEditor();
    await user.click(screen.getByRole("button", { name }));
    const points = curve()!.points;
    expect(points.map(({ transition }) => transition)).toEqual(transitions);
    expect(points.map(({ level }) => level > 0)).toEqual([false, true]);
    expect(points[1]!.atSeconds).toBe(peakAt);
  });

  it("points to a periodic condition when it only switches the output", async () => {
    const { user, row } = renderEditor();
    await user.click(screen.getByRole("button", { name: "Square" }));
    fireEvent.change(row(2).getByRole("textbox", { name: "Level" }), {
      target: { value: "0" },
    });
    expect(
      screen.getByText(/^This only switches the output.*Periodic instead/),
    ).toBeVisible();
    await user.click(screen.getByRole("switch", { name: "Random drift" }));
    expect(screen.queryByText(/^This only switches the output/)).toBeNull();
  });

  it("explains points that share a place or come after the end", () => {
    const { setPlace, curve } = renderEditor();
    setPlace(2, "0");
    expect(screen.getByText("Already used")).toBeVisible();
    setPlace(2, "10");
    expect(screen.getByText("After the end")).toBeVisible();
    expect(screen.getByText(/^Complete the fields/)).toBeVisible();
    expect(curve()).toBeNull();
  });

  it("warns about a cycle that is short for the output's timeout", () => {
    renderEditor({ timeoutSeconds: 180 });
    expect(screen.getByText(/at most every 3 min because/)).toBeVisible();
    setNumber("Repeats every", "12");
    expect(screen.queryByText(/at most every 3 min because/)).toBeNull();
  });

  it("shows a switched output as on and off", () => {
    renderEditor({ isPwm: false });
    expect(screen.getByText(/^Now, at .*: (On|Off)$/)).toBeVisible();
    expect(
      screen.getByRole("textbox", { name: "Turn on when the curve reaches" }),
    ).toBeVisible();
  });
});
