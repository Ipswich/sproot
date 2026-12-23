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
  it("picks a part of the world by latitude", () => {
    const { curve } = renderEditor();
    expect(curve()?.latitude).toBe(0);
    setNumber("Latitude", "-33.9");
    expect(curve()?.latitude).toBe(-33.9);

    setNumber("Latitude", "");
    expect(screen.getByText("Enter a latitude")).toBeVisible();
    expect(screen.getByText(/^Complete the fields/)).toBeVisible();
    expect(curve()).toBeNull();
  });

  it("stays at a date, which moves back in a shorter month", async () => {
    const { user, curve } = renderEditor();
    expect(curve()?.date).toBeNull();
    await user.click(screen.getByRole("switch", { name: "Fixed date" }));
    expect(curve()?.date).toBe("06-21");

    await chooseOption(user, "Month", "January");
    await chooseOption(user, "Day", "31st");
    expect(curve()?.date).toBe("01-31");
    await chooseOption(user, "Month", "April");
    expect(curve()?.date).toBe("04-30");

    await user.click(screen.getByRole("switch", { name: "Fixed date" }));
    expect(curve()?.date).toBeNull();
  });

  it("puts noon at a set time, or at the real one with a location", async () => {
    const { user, curve } = renderEditor({ settings: LOCATION });
    fireEvent.change(screen.getByLabelText("Apex time"), {
      target: { value: "00:30" },
    });
    expect(curve()?.noon).toBe("00:30");
    fireEvent.change(screen.getByLabelText("Apex time"), {
      target: { value: "" },
    });
    expect(screen.getByText("Enter a time")).toBeVisible();
    expect(curve()).toBeNull();

    const isFixed = screen.getByRole("switch", { name: "Fixed solar apex" });
    await waitFor(() => expect(isFixed).toBeEnabled());
    expect(screen.queryByText(/set the latitude and longitude/)).toBeNull();
    await user.click(isFixed);
    expect(curve()?.noon).toBeNull();
    expect(screen.queryByLabelText("Apex time")).toBeNull();
    await user.click(isFixed);
    expect(curve()?.noon).toBe("12:00");
  });

  it("keeps a set noon without a location", () => {
    renderEditor();
    const isFixed = screen.getByRole("switch", { name: "Fixed solar apex" });
    expect(isFixed).toBeChecked();
    expect(isFixed).toBeDisabled();
  });

  it("warns when it needs a location that is gone", () => {
    renderEditor({ sun: defaultSun(45.5) });
    expect(screen.getByText(/the curve is at 0%/)).toBeVisible();
    expect(screen.getByText(/set the latitude and longitude/)).toBeVisible();
    expect(
      screen.getByRole("switch", { name: "Fixed solar apex" }),
    ).toBeEnabled();
  });

  it("scales the brightness to the season, or not", async () => {
    const { user, curve } = renderEditor();
    const isScaled = screen.getByRole("switch", {
      name: "Seasonal brightness",
    });
    expect(isScaled).toBeChecked();
    await user.click(isScaled);
    expect(curve()?.fullSun).toBe("day");
    await user.click(isScaled);
    expect(curve()?.fullSun).toBe("year");
  });
});
