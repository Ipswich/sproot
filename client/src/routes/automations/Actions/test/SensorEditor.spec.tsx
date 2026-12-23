import type { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { stubApi } from "../../../../test/api";
import { chooseOption } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import { defaultLevel } from "../outputLevelForm";
import SensorEditor from "../SensorEditor";
import { defaultSensor, toSensorCurve } from "../sensorLevelForm";

const BENCH = {
  id: 1,
  name: "Bench",
  units: { humidity: "%rH", pressure: "hPa" },
  lastReading: { humidity: "70" },
  lastReadingTime: new Date(),
} as unknown as ISensorBase;
const BED = {
  id: 2,
  name: "Bed",
  units: { moisture: "%" },
  lastReading: {},
  lastReadingTime: null,
} as unknown as ISensorBase;

function renderEditor({
  sensors = { 1: BENCH, 2: BED } as Record<string, ISensorBase>,
  value = defaultSensor(BENCH),
  isPwm = true,
} = {}) {
  stubApi({ "GET /sensors": sensors });
  let current = value;
  function Harness() {
    const [sensor, setSensor] = useState(current);
    current = sensor;
    const [range, setRange] = useState(defaultLevel(isPwm).range);
    const [variation, setVariation] = useState(defaultLevel(isPwm).variation);
    return (
      <SensorEditor
        value={sensor}
        onChange={setSensor}
        range={range}
        onRangeChange={setRange}
        variation={variation}
        onVariationChange={setVariation}
        isPwm={isPwm}
      />
    );
  }
  renderWithProviders(<Harness />);
  return { user: userEvent.setup(), curve: () => toSensorCurve(current) };
}

const point = (number: number) =>
  within(screen.getByRole("group", { name: `Point ${number}` }));

describe("SensorEditor", () => {
  it("shows the level at the current reading", async () => {
    renderEditor();
    expect(await screen.findByText("Now, at 70%rH: 50%")).toBeVisible();
  });

  it("shows an output without a recent reading as off", async () => {
    renderEditor({
      sensors: {
        1: { ...BENCH, lastReadingTime: new Date(Date.now() - 600_000) },
      },
    });
    expect(await screen.findByText("No recent reading: 0%")).toBeVisible();
  });

  it("shows a reading saved in Fahrenheit without its extra decimals, and keeps them", async () => {
    const reading = ((85 - 32) * 5) / 9;
    const value = defaultSensor(BENCH);
    value.points[1]!.reading = reading;
    const { curve } = renderEditor({ value });
    await screen.findByRole("group", { name: "Point 2" });
    expect(point(2).getByLabelText("At")).toHaveValue("29.444%rH");
    expect(curve()!.points[0]!.reading).toBe(reading);
  });

  it("changes the sensor and the reading, with points that fit", async () => {
    const { user, curve } = renderEditor();
    await screen.findByText(/^Now, at/);
    await chooseOption(user, "Reading", "Pressure");
    expect(curve()).toMatchObject({ sensorId: 1, readingType: "pressure" });
    expect(curve()?.points[0]?.reading).toBe(1000);

    await chooseOption(user, "Sensor", "Bed");
    expect(curve()).toMatchObject({ sensorId: 2, readingType: "moisture" });
  });

  it("edits, adds and removes points", async () => {
    const { user, curve } = renderEditor();
    await user.click(screen.getByRole("button", { name: "Add point" }));
    expect(
      curve()?.points.map(({ reading, level }) => [reading, level]),
    ).toEqual([
      [60, 0],
      [70, 50],
      [80, 100],
    ]);

    await user.click(screen.getByRole("button", { name: "Remove point 2" }));
    await user.clear(point(1).getByLabelText("At"));
    expect(screen.getByText("Enter a reading")).toBeVisible();
    expect(curve()).toBeNull();
    await user.type(point(1).getByLabelText("At"), "55.5");
    expect(curve()?.points[0]?.reading).toBe(55.5);
  });

  it("shows when a switched output is on, and points to a sensor condition", async () => {
    renderEditor({ isPwm: false });
    expect(await screen.findByText(/^On at \d+% or more$/)).toBeVisible();
    expect(
      screen.getByText(/^This only switches.*a Sensor condition instead/),
    ).toBeVisible();
  });

  it("asks for another sensor when it was deleted", async () => {
    renderEditor({ sensors: { 2: BED } });
    expect(await screen.findByText(/^This sensor was deleted/)).toBeVisible();
  });

  it("says so when there are no sensors", async () => {
    renderEditor({ sensors: {} });
    expect(
      await screen.findByText(/^There are no sensors to follow/),
    ).toBeVisible();
  });
});
