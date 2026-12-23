import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { stubApi } from "../../../../test/api";
import { chooseOption, setNumber } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import { defaultLevel, defaultSun, toSun } from "../outputLevelForm";
import SunEditor from "../SunEditor";

const LOCATION = { "system.latitude": "45.5", "system.longitude": "-122.6" };

function renderEditor({ settings = {}, sun = defaultSun(undefined) } = {}) {
  stubApi({ "GET /settings": settings });
  let current = sun;
  function Harness() {
    const [value, setValue] = useState(current);
    current = value;
    const [range, setRange] = useState(defaultLevel(true).range);
    const [variation, setVariation] = useState(defaultLevel(true).variation);
    return (
      <SunEditor
        sun={value}
        onChange={setValue}
        range={range}
        onRangeChange={setRange}
        variation={variation}
        onVariationChange={setVariation}
        isPwm
        timeoutSeconds={0}
      />
    );
  }
  renderWithProviders(<Harness />);
  return { user: userEvent.setup(), curve: () => toSun(current) };
}

describe("SunEditor", () => {
  it("picks a part of the world, by name or by latitude", async () => {
    const { user, curve } = renderEditor();
    expect(screen.getByText(/^The equator\./)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Tropics" }));
    expect(curve()?.latitude).toBe(15);

    setNumber("Latitude", "-33.9");
    expect(curve()?.latitude).toBe(-33.9);
    expect(screen.getByText(/^33.9° south\./)).toBeVisible();

    setNumber("Latitude", "");
    expect(screen.getByText("Enter a latitude")).toBeVisible();
    expect(screen.getByText(/^Complete the fields/)).toBeVisible();
    expect(curve()).toBeNull();
  });

  it("stays at a date, which moves back in a shorter month", async () => {
    const { user, curve } = renderEditor();
    expect(curve()?.date).toBeNull();
    await chooseOption(user, "Time of year", "Always the same date");
    expect(curve()?.date).toBe("06-21");

    await chooseOption(user, "Month", "January");
    await chooseOption(user, "Day", "31st");
    expect(curve()?.date).toBe("01-31");
    await chooseOption(user, "Month", "April");
    expect(curve()?.date).toBe("04-30");

    await chooseOption(user, "Time of year", "Follows the calendar");
    expect(curve()?.date).toBeNull();
  });

  it("puts noon at a set time, or at the real one with a location", async () => {
    const { user, curve } = renderEditor({ settings: LOCATION });
    fireEvent.change(screen.getByLabelText("Time"), {
      target: { value: "00:30" },
    });
    expect(curve()?.noon).toBe("00:30");
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "" } });
    expect(screen.getByText("Enter a time")).toBeVisible();
    expect(curve()).toBeNull();

    await screen.findByRole("button", { name: "Your location" });
    await chooseOption(user, "Highest at", "The real solar noon");
    expect(curve()?.noon).toBeNull();
    expect(screen.queryByLabelText("Time")).toBeNull();
  });

  it("offers your own sun only with a location", async () => {
    const { user, curve } = renderEditor({ settings: LOCATION });
    await user.click(
      await screen.findByRole("button", { name: "Your location" }),
    );
    expect(curve()?.latitude).toBe(45.5);
    expect(screen.queryByText(/set the latitude and longitude/)).toBeNull();
  });

  it("warns when it needs a location that is gone", async () => {
    renderEditor({ sun: defaultSun(45.5) });
    expect(screen.getByText(/the curve is at 0%/)).toBeVisible();
    expect(screen.getByText(/set the latitude and longitude/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Your location" })).toBeNull();
  });

  it("chooses the sun that counts as full", async () => {
    const { user, curve } = renderEditor();
    await chooseOption(user, "100% is", "A sun straight overhead");
    await waitFor(() => expect(curve()?.fullSun).toBe("overhead"));
  });
});
