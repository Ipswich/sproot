import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { useLoaderData } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../test/api";
import { renderWithProviders } from "../../../test/render";
import {
  sensorDataOrderKey,
  sensorsToggledKey,
} from "../../utility/LocalStorageKeys";
import SensorData from "../SensorData";

vi.mock("../components/ReadingsChartContainer", () => ({
  default: () => null,
}));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useLoaderData: vi.fn(),
}));

const UNITS = { temperature: "°C", humidity: "%rH" };
const sensor = (
  id: number,
  name: string,
  lastReading: Partial<Record<keyof typeof UNITS, string>>,
  deviceZoneId: number | null = null,
) =>
  ({
    id,
    name,
    color: "teal",
    deviceZoneId,
    lastReading,
    units: Object.fromEntries(
      Object.keys(lastReading).map((type) => [
        type,
        UNITS[type as keyof typeof UNITS],
      ]),
    ),
  }) as unknown as ISensorBase;

const BENCH = sensor(1, "Bench", { temperature: "20", humidity: "50" });
const SHELF = sensor(2, "Shelf", { temperature: "21" });

beforeEach(() => {
  vi.mocked(useLoaderData).mockReturnValue("temperature");
});

function renderPage(sensors: ISensorBase[]) {
  const responses: Record<string, unknown> = {
    "GET /sensors": Object.fromEntries(sensors.map((s) => [s.id, s])),
    "GET /device-zones": [{ id: 1, name: "Greenhouse" }],
  };
  stubApi(responses);
  const { rerender } = renderWithProviders(<SensorData />);
  return {
    responses,
    user: userEvent.setup(),
    goTo: (readingType: string) => {
      vi.mocked(useLoaderData).mockReturnValue(readingType);
      rerender(<SensorData />);
    },
  };
}

/** The name and reading of each line in the list. */
const rows = () =>
  screen
    .getAllByRole("button", { name: /^Show only/ })
    .map(({ parentElement }) =>
      parentElement!.textContent.replace("Only", " "),
    );
const line = (name: string) =>
  screen.getByRole("button", { name: `Show ${name}` });

describe("SensorData", () => {
  it("lists the readings of its reading type in the saved order", async () => {
    localStorage.setItem(
      sensorDataOrderKey("temperature", -1),
      JSON.stringify([{ id: 2 }]),
    );
    const { goTo } = renderPage([BENCH, SHELF]);
    await screen.findByText("Bench");
    expect(rows()).toEqual(["Shelf 21 °C", "Bench 20 °C"]);

    goTo("humidity");
    await waitFor(() => expect(rows()).toEqual(["Bench 50 %rH"]));
  });

  it("groups the sensors by zone", async () => {
    renderPage([BENCH, sensor(3, "Vent", { temperature: "25" }, 1)]);
    expect(
      await screen.findByRole("button", { name: "Greenhouse" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Default" })).toBeVisible();
  });

  it("shows new readings as they come in", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { responses } = renderPage([BENCH]);
      await screen.findByText("20 °C");
      responses["GET /sensors"] = {
        "1": sensor(1, "Bench", { temperature: "23" }),
      };
      await act(() => vi.advanceTimersByTimeAsync(61000));

      expect(await screen.findByText("23 °C")).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it("remembers the sensors hidden for each reading type", async () => {
    const { user, goTo } = renderPage([BENCH, SHELF]);
    await screen.findByText("Bench");
    await user.click(line("Bench"));
    await waitFor(() =>
      expect(line("Bench")).toHaveAttribute("aria-pressed", "false"),
    );
    expect(
      JSON.parse(localStorage.getItem(sensorsToggledKey("temperature"))!),
    ).toEqual(["1"]);

    goTo("humidity");
    await waitFor(() =>
      expect(line("Bench")).toHaveAttribute("aria-pressed", "true"),
    );

    goTo("temperature");
    await waitFor(() =>
      expect(line("Bench")).toHaveAttribute("aria-pressed", "false"),
    );
  });

  it("keeps sensors hidden that were stored by name", async () => {
    localStorage.setItem(sensorsToggledKey("temperature"), '["Bench"]');
    const { user } = renderPage([BENCH, SHELF]);
    await screen.findByText("1 of 2 shown");
    await user.click(line("Bench"));
    expect(line("Bench")).toHaveAttribute("aria-pressed", "true");
    expect(localStorage.getItem(sensorsToggledKey("temperature"))).toBe("[]");
  });

  it("shows temperatures in Fahrenheit from when they are asked for", async () => {
    const { user } = renderPage([BENCH]);
    await screen.findByText("20 °C");
    await user.click(screen.getByRole("switch", { name: "Use Fahrenheit" }));
    expect(await screen.findByText("68 °F")).toBeVisible();

    cleanup();
    renderPage([BENCH]);
    expect(await screen.findByText("68 °F")).toBeVisible();
  });
});
