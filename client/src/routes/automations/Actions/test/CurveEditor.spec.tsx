import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../../test/render";
import CurveEditor from "../CurveEditor";
import { stubApi } from "../../../../test/api";
import { chooseOption, setNumber } from "../../../../test/forms";
import {
  defaultLevel,
  presetPoints,
  toCurve,
  toRange,
  toVariation,
} from "../outputLevelForm";

const LOCATION = { "system.latitude": "45.5", "system.longitude": "-122.6" };

function renderEditor({
  isPwm = true,
  timeoutSeconds = 0,
  settings = {},
  points: initialPoints = presetPoints("ramp", 60),
} = {}) {
  stubApi({ "GET /settings": settings });
  let points = initialPoints;
  let { range, variation } = defaultLevel(isPwm);
  function Harness() {
    const [value, setValue] = useState(points);
    points = value;
    const [rangeValue, setRange] = useState(range);
    range = rangeValue;
    const [variationValue, setVariation] = useState(variation);
    variation = variationValue;
    return (
      <CurveEditor
        points={value}
        onChange={setValue}
        range={rangeValue}
        onRangeChange={setRange}
        variation={variationValue}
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
    setTime: (number: number, value: string) =>
      fireEvent.change(row(number).getByLabelText("At"), { target: { value } }),
    setLevel: (number: number, value: string) =>
      fireEvent.change(row(number).getByRole("textbox", { name: "Level" }), {
        target: { value },
      }),
    range: () => toRange(range, isPwm),
    variation: () => toVariation(variation),
    curve: () =>
      toCurve(points)?.points.map((point) => [
        "time" in point && point.time,
        point.level,
        point.transition,
      ]),
  };
}

describe("CurveEditor", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("changes a point's time, level and transition", async () => {
    const { user, row, setTime, setLevel, curve } = renderEditor();
    setTime(1, "07:30");
    setLevel(1, "15");
    await user.click(row(1).getByRole("combobox", { name: "Transition" }));
    await user.click(await screen.findByRole("option", { name: "Step" }));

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

  it("adds random drift and events to a curve", async () => {
    const { user, variation } = renderEditor({ timeoutSeconds: 600 });
    expect(variation()).toBeNull();
    await user.click(screen.getByRole("switch", { name: "Random drift" }));
    setNumber("Drift by", "20");
    expect(variation()).toMatchObject({
      drift: { amount: 20, everyMinutes: 30 },
    });
    expect(variation()).not.toHaveProperty("events");
    expect(screen.queryByText(/shorter than this output/)).toBeNull();

    await user.click(
      screen.getByRole("switch", { name: "Random dips or boosts" }),
    );
    await user.click(screen.getByRole("radio", { name: "Boosts" }));
    setNumber("Boost limit", "40");
    expect(variation()?.events).toEqual({
      change: 40,
      everyMinutes: 60,
      minMinutes: 5,
      maxMinutes: 15,
    });
    expect(screen.getByText(/shorter than this output/)).toBeVisible();

    expect(
      screen.getByText("One boost per window, at a random time"),
    ).toBeVisible();

    setNumber("Maximum duration", "4");
    expect(
      screen.getByText("Must be equal or greater than the minimum duration"),
    ).toBeVisible();
    expect(screen.getByText(/^Complete the fields/)).toBeVisible();
    expect(variation()).toBeNull();
  });

  it("moves a point to an event with an offset, and back", async () => {
    const { user, row, curve } = renderEditor({ settings: LOCATION });
    const useEvent = row(1).getByRole("button", {
      name: "Use a solar or lunar event",
    });
    await waitFor(() => expect(useEvent).toBeEnabled());
    await user.click(useEvent);
    await user.click(row(1).getByRole("combobox", { name: "At" }));
    await user.click(await screen.findByRole("option", { name: "Dawn" }));
    setNumber("Offset", "-15");

    expect(row(1).getByText(/^Today at \d+:\d\d[AP]M$/)).toBeVisible();
    expect(curve()?.[0]).toEqual(["dawn", 0, "linear"]);

    await user.click(row(1).getByRole("button", { name: "Use a clock time" }));
    expect(row(1).queryByText(/^Today at/)).toBeNull();
    expect(curve()?.map(([time]) => time)).not.toContain("dawn");
  });

  it("sets an event's offset under the point on a phone", async () => {
    const matchMedia = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...matchMedia(query),
      matches: matchMedia(query).matches || query === "(max-width: 48em)",
    }));
    const { user, row, curve } = renderEditor({ settings: LOCATION });
    const toEvent = row(1).getByRole("button", {
      name: "Use a solar or lunar event",
    });
    await waitFor(() => expect(toEvent).toBeEnabled());
    await user.click(toEvent);
    expect(row(1).getAllByLabelText("Offset")).toHaveLength(1);
    expect(row(1).getByText(/^Today at/)).toBeInTheDocument();
    setNumber("Offset", "-15");
    expect(screen.getByLabelText("Offset")).toHaveValue("-15 min");

    await user.click(row(1).getByRole("button", { name: "Use a clock time" }));
    await waitFor(() =>
      expect(screen.queryByLabelText("Offset")).not.toBeInTheDocument(),
    );
    expect(curve()).toHaveLength(3);
  });

  it("starts from sunrise to sunset", async () => {
    const { user, curve } = renderEditor({ settings: LOCATION });
    const preset = screen.getByRole("button", { name: "Sunrise to sunset" });
    await waitFor(() => expect(preset).toBeEnabled());
    await user.click(preset);

    expect(curve()).toEqual([
      ["sunrise", 0, "easeOut"],
      ["solarNoon", 60, "easeIn"],
      ["sunset", 0, "step"],
    ]);
  });

  it("offers no events without a location, and says how to get them", () => {
    const { row } = renderEditor();
    expect(
      row(1).getByRole("button", { name: "Use a solar or lunar event" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Sunrise to sunset" }),
    ).toBeDisabled();
    expect(screen.getByText(/set the latitude and longitude/)).toBeVisible();
  });

  it("warns when too few points happen today", () => {
    const points = presetPoints("daylight", 60);
    renderEditor({ points });
    expect(
      screen.getAllByText("Left out: the location is not set"),
    ).toHaveLength(3);
    expect(screen.getByText(/^Fewer than two points happen/)).toBeVisible();
  });

  it("limits a curve, and shows the current value after the limit", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 4, 10, 12, 0) });
    const { user, range } = renderEditor();
    expect(range()).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Maximum value" })).toBeNull();
    const limits = screen.getByRole("switch", { name: "Output limits" });
    await user.click(limits);
    expect(screen.queryByText("Output")).toBeNull();

    setNumber("Maximum value", "50");
    expect(screen.getByText("Now, at 12:00PM: 50%")).toBeVisible();
    expect(screen.getByText("Output")).toBeVisible();
    expect(
      screen.queryByRole("combobox", { name: "Below minimum value" }),
    ).toBeNull();

    setNumber("Minimum value", "10");
    expect(
      screen.getByRole("combobox", { name: "Below minimum value" }),
    ).toHaveValue("Hold minimum");
    expect(range()?.belowMinimum).toBe("hold");
    await chooseOption(user, "Below minimum value", "Off");
    expect(range()).toEqual({
      minimum: 10,
      maximum: 50,
      fit: "clamp",
      belowMinimum: "off",
    });

    const isScaled = screen.getByRole("switch", {
      name: "Scale output to min/max values",
    });
    expect(isScaled).not.toBeChecked();
    await user.click(isScaled);
    expect(range()?.fit).toBe("scale");
    expect(screen.getByText("Now, at 12:00PM: 34%")).toBeVisible();
    const isOffAtMinimum = screen.getByRole("switch", {
      name: "Off at minimum",
    });
    expect(isOffAtMinimum).toBeChecked();
    await user.click(isOffAtMinimum);
    expect(range()?.belowMinimum).toBe("hold");
    await user.click(isOffAtMinimum);
    expect(range()?.belowMinimum).toBe("raise");

    await user.click(limits);
    expect(range()).toBeNull();
    expect(screen.getByText("Now, at 12:00PM: 60%")).toBeVisible();
    await user.click(limits);
    expect(range()).toMatchObject({ minimum: 10, maximum: 50, fit: "scale" });
  });

  it("explains a range that is the wrong way around", async () => {
    const { user } = renderEditor();
    await user.click(screen.getByRole("switch", { name: "Output limits" }));
    setNumber("Minimum value", "40");
    setNumber("Maximum value", "30");

    expect(screen.getByText("Must be the minimum or more")).toBeVisible();
    expect(screen.queryByText(/^Now, at/)).toBeNull();
  });

  it("sets the level that turns a switched output on", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 4, 10, 9, 0) });
    const { range } = renderEditor({ isPwm: false });
    expect(screen.queryByRole("textbox", { name: "Maximum value" })).toBeNull();

    expect(
      screen
        .getByRole("textbox", { name: "Turn on when the curve reaches" })
        .compareDocumentPosition(
          screen.getByRole("group", { name: "Point 1" }),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText("Curve")).toBeVisible();
    expect(screen.getByText("On at 1% or more")).toBeVisible();
    setNumber("Turn on when the curve reaches", "31");
    expect(screen.getByText("On at 31% or more")).toBeVisible();
    expect(screen.getByText("Now, at 9:00AM: Off")).toBeVisible();
    setNumber("Turn on when the curve reaches", "30");
    expect(screen.getByText("Now, at 9:00AM: On")).toBeVisible();
    expect(range()).toEqual({
      minimum: 30,
      maximum: 100,
      fit: "clamp",
      belowMinimum: "off",
    });
  });
});
