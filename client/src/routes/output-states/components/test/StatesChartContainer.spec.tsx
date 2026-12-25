import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MantineProvider } from "@mantine/core";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, CHART_NOW, stubChartApi } from "../../../../test/chartData";
import { testOutput } from "../../../../test/outputs";
import type { StatesChartProps } from "../StatesChart";
import StatesChartContainer from "../StatesChartContainer";

const chart = vi.hoisted(() => vi.fn<(props: StatesChartProps) => void>());
vi.mock("../StatesChart", () => ({
  default: (props: StatesChartProps) => {
    chart(props);
    return <div data-testid="chart" />;
  },
}));

const PUMP = testOutput({ id: 4, name: "Pump", deviceZoneId: 1 });
const FAN = testOutput({ id: 5, name: "Fan", deviceZoneId: 2 });

beforeEach(() => {
  vi.useFakeTimers({ now: CHART_NOW, shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  chart.mockClear();
});

function renderChart(
  outputs: IOutputBase[],
  closedZoneIds: string[] = [],
  downsample = "auto",
) {
  const byId = Object.fromEntries(outputs.map((o) => [o.id, o]));
  const api = stubChartApi({ responses: { "/outputs": byId }, units: "%" });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(["outputs"], byId);
  const element = (chartInterval: string) => (
    <MantineProvider env="test">
      <QueryClientProvider client={queryClient}>
        <StatesChartContainer
          chartInterval={chartInterval}
          toggledDeviceZones={closedZoneIds}
          aggregate="avg"
          downsampleSelection={downsample}
        />
      </QueryClientProvider>
    </MantineProvider>
  );
  const { rerender } = render(element("24"));
  return { api, showHours: (hours: string) => rerender(element(hours)) };
}

const shown = () => chart.mock.lastCall![0];
const shownSeries = () => shown().chartSeries.map(({ name }) => name);
const lastValueTime = () =>
  shown()
    .dataSeries.filter(({ Pump }) => Pump !== undefined)
    .at(-1)?.rawTimestamp;

describe("StatesChartContainer", () => {
  it("uses the outputs that another page already loaded", async () => {
    const { api } = renderChart([PUMP]);
    await waitFor(() => expect(shownSeries()).toEqual(["Pump"]));
    expect(api.requests).toEqual([
      { path: "/outputs/4/data", end: "2026-03-20T09:55:00.000Z" },
    ]);
  });

  it("moves on as new data becomes available, without hiding the chart", async () => {
    const { api } = renderChart([PUMP]);
    await waitFor(() =>
      expect(lastValueTime()).toBe("2026-03-20T09:55:00.000Z"),
    );
    chart.mockClear();
    await advance(5 * 60_000);

    await waitFor(() =>
      expect(lastValueTime()).toBe("2026-03-20T10:00:00.000Z"),
    );
    expect(api.requests).toHaveLength(2);
    expect(chart.mock.calls.some(([props]) => props.chartRendering)).toBe(
      false,
    );
    expect(chart.mock.calls.some(([props]) => props.showEmptyState)).toBe(
      false,
    );
  });

  it("checks for the newest data until the server has it", async () => {
    const { api } = renderChart([PUMP]);
    await waitFor(() => expect(api.requests).toHaveLength(1));
    api.averages.until = "2026-03-20T09:55:00.000Z";
    await advance(3 * 60_000 + 30_000);
    expect(api.requests.length).toBeGreaterThan(1);
    expect(lastValueTime()).toBe("2026-03-20T09:55:00.000Z");

    delete api.averages.until;
    await advance(15_000);
    await waitFor(() =>
      expect(lastValueTime()).toBe("2026-03-20T10:00:00.000Z"),
    );
    const { length } = api.requests;
    await advance(60_000);
    expect(api.requests).toHaveLength(length);
  });

  it("stops checking for data that was never recorded", async () => {
    const { api, showHours } = renderChart([PUMP], [], "1h");
    api.averages.until = "2026-03-20T08:00:00.000Z";
    showHours("12");
    await advance(3 * 60_000);
    expect(api.requests.length).toBeGreaterThan(2);
    const { length } = api.requests;
    await advance(20 * 60_000);
    expect(api.requests).toHaveLength(length);
  });

  it("does not check for resolutions without averages", async () => {
    const { api, showHours } = renderChart([PUMP], [], "15 minutes");
    api.averages.until = "2026-03-20T09:00:00.000Z";
    showHours("12");
    await advance(5 * 60_000);
    expect(api.requests).toHaveLength(2);
  });

  it("shows that it is loading after a change of interval", async () => {
    const { showHours } = renderChart([PUMP]);
    await waitFor(() => expect(shownSeries()).toEqual(["Pump"]));
    showHours("12");
    expect(shown().chartRendering).toBe(true);
    await waitFor(() => expect(shown().chartRendering).toBe(false));
  });

  it("shows the outputs that loaded when another fails, and tries again", async () => {
    const { api, showHours } = renderChart([PUMP, FAN]);
    api.failing.add("/outputs/5/data");
    showHours("12");
    expect(await screen.findByText(/Showing partial results/)).toBeVisible();
    expect(screen.getByTestId("chart")).toBeVisible();
    expect(shownSeries()).toContain("Pump");

    api.failing.clear();
    await advance(30_000);
    await waitFor(() => expect(shownSeries()).toEqual(["Pump", "Fan"]));
    expect(screen.queryByText(/Showing partial results/)).toBeNull();
  });

  it("shows why when nothing could be loaded, and tries again", async () => {
    const { api, showHours } = renderChart([PUMP]);
    api.failing.add("/outputs/4/data");
    showHours("12");
    expect(await screen.findByText(/Error loading chart data/)).toBeVisible();
    expect(screen.queryByTestId("chart")).toBeNull();

    api.failing.clear();
    await advance(30_000);
    expect(await screen.findByTestId("chart")).toBeVisible();
  });

  it("leaves out closed zones, unless there is only one zone", async () => {
    renderChart([PUMP, FAN], ["1"]);
    await waitFor(() => expect(shownSeries()).toEqual(["Fan"]));
  });

  it("shows the outputs of the only zone even when it was closed before", async () => {
    renderChart([PUMP], ["1"]);
    await waitFor(() => expect(shownSeries()).toEqual(["Pump"]));
  });
});
