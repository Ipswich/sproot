import type { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, CHART_NOW, stubChartApi } from "../../../../test/chartData";
import { renderWithProviders } from "../../../../test/render";
import type { ReadingsChartProps } from "../ReadingsChart";
import ReadingsChartContainer from "../ReadingsChartContainer";

const chart = vi.hoisted(() => vi.fn<(props: ReadingsChartProps) => void>());
vi.mock("../ReadingsChart", () => ({
  default: (props: ReadingsChartProps) => {
    chart(props);
    return <div data-testid="chart" />;
  },
}));

const sensor = (id: number, name: string, deviceZoneId: number) =>
  ({
    id,
    name,
    deviceZoneId,
    color: "teal",
    units: { temperature: "°C" },
  }) as unknown as ISensorBase;
const BENCH = sensor(1, "Bench", 1);
const SHELF = sensor(2, "Shelf", 2);

beforeEach(() => {
  vi.useFakeTimers({ now: CHART_NOW, shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  chart.mockClear();
});

function renderChart(
  sensors: ISensorBase[],
  { hiddenSensors = [] as string[], failing = [] as string[] } = {},
) {
  const api = stubChartApi({
    responses: {
      "/sensors": Object.fromEntries(sensors.map((s) => [s.id, s])),
    },
    units: "°C",
  });
  failing.forEach((path) => api.failing.add(path));
  renderWithProviders(
    <ReadingsChartContainer
      readingType="temperature"
      chartInterval="24"
      hiddenSensors={hiddenSensors}
      useAlternateUnits={false}
      aggregate="avg"
      downsampleSelection="auto"
      showReferenceLines={false}
    />,
  );
  return api;
}

const shown = () => chart.mock.lastCall![0];
const shownSeries = () => shown().chartSeries.map(({ name }) => name);

describe("ReadingsChartContainer", () => {
  it("moves on as new readings become available", async () => {
    renderChart([BENCH]);
    await waitFor(() => expect(shownSeries()).toEqual(["Bench"]));
    await advance(5 * 60_000);

    await waitFor(() =>
      expect(
        shown()
          .dataSeries.filter(({ Bench }) => Bench !== undefined)
          .at(-1)?.rawTimestamp,
      ).toBe("2026-03-20T10:00:00.000Z"),
    );
  });

  it("shows the sensors that loaded when another fails", async () => {
    renderChart([BENCH, SHELF], { failing: ["/sensors/2/data"] });
    expect(await screen.findByText(/Showing partial results/)).toBeVisible();
    expect(shownSeries()).toEqual(["Bench"]);
  });

  it("shows why when nothing could be loaded", async () => {
    renderChart([BENCH], { failing: ["/sensors/1/data"] });
    expect(await screen.findByText(/Error loading chart data/)).toBeVisible();
    expect(screen.queryByTestId("chart")).toBeNull();
  });

  it.each(["1", "Bench"])("leaves out a sensor hidden as %s", async (entry) => {
    renderChart([BENCH, SHELF], { hiddenSensors: [entry] });
    await waitFor(() => expect(shownSeries()).toEqual(["Shelf"]));
  });

  it("says so when every sensor is hidden", async () => {
    renderChart([BENCH], { hiddenSensors: ["1"] });
    await waitFor(() => expect(shown().allSensorsHidden).toBe(true));
    expect(shown().chartRendering).toBe(false);
  });
});
