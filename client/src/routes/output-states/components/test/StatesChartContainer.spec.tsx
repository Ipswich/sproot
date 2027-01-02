import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MantineProvider } from "@mantine/core";
import type { Output } from "@sproot/common/api/v2/Schemas";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, CHART_NOW, stubChartApi } from "../../../../test/chartData";
import { TestRouter } from "../../../../test/TestRouter";
import { AUTHENTICATION_OFF } from "../../../../test/sessions";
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
  outputs: Output[],
  hiddenOutputs: string[] = [],
  downsample = "auto",
  session = AUTHENTICATION_OFF,
) {
  const api = stubChartApi({ responses: { "/outputs": outputs }, units: "%" });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(["outputs"], outputs);
  const element = (chartInterval: string, hidden = hiddenOutputs) => (
    <MantineProvider env="test">
      <QueryClientProvider client={queryClient}>
        <TestRouter session={session}>
          <StatesChartContainer
            chartInterval={chartInterval}
            hiddenOutputs={hidden}
            aggregate="avg"
            downsampleSelection={downsample}
          />
        </TestRouter>
      </QueryClientProvider>
    </MantineProvider>
  );
  const { rerender } = render(element("24"));
  return {
    api,
    showHours: (hours: string) => rerender(element(hours)),
    hide: (...names: string[]) => rerender(element("24", names)),
  };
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

  it("asks for and shows whole days of the server's time zone", async () => {
    const { api, showHours } = renderChart([PUMP], [], "1d", {
      ...AUTHENTICATION_OFF,
      timeZone: "Asia/Kolkata",
    });
    showHours("72");
    await waitFor(() =>
      expect(lastValueTime()).toBe("2026-03-18T18:30:00.000Z"),
    );
    expect(api.requests.at(-1)!.end).toBe("2026-03-18T18:30:00.000Z");
    expect(shown().dataSeries.map(({ rawTimestamp }) => rawTimestamp)).toEqual([
      "2026-03-17T18:30:00.000Z",
      "2026-03-18T18:30:00.000Z",
      "2026-03-19T18:30:00.000Z",
    ]);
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

  it("leaves out hidden outputs without loading them", async () => {
    const { api } = renderChart([PUMP, FAN], ["4"]);
    await waitFor(() => expect(shownSeries()).toEqual(["Fan"]));
    expect(api.requests.map(({ path }) => path)).toEqual(["/outputs/5/data"]);
  });

  it("hides and shows an output again without loading anything", async () => {
    const { api, hide } = renderChart([PUMP, FAN]);
    await waitFor(() => expect(shownSeries()).toEqual(["Pump", "Fan"]));
    chart.mockClear();
    hide("4");
    expect(shownSeries()).toEqual(["Fan"]);
    expect(shown().dataSeries.some((point) => "Pump" in point)).toBe(false);

    hide();
    expect(shownSeries()).toEqual(["Pump", "Fan"]);
    expect(api.requests).toHaveLength(2);
    expect(chart.mock.calls.some(([props]) => props.chartRendering)).toBe(
      false,
    );
  });

  it("keeps the other lines while an output that was hidden loads", async () => {
    const { hide } = renderChart([PUMP, FAN], ["4"]);
    await waitFor(() => expect(shownSeries()).toEqual(["Fan"]));
    chart.mockClear();
    hide();
    await waitFor(() => expect(shownSeries()).toEqual(["Pump", "Fan"]));
    expect(chart.mock.calls.some(([props]) => props.chartRendering)).toBe(
      false,
    );
    expect(chart.mock.calls.some(([props]) => props.showEmptyState)).toBe(
      false,
    );
  });

  it("says so when every output is hidden, and loads the first one shown", async () => {
    const { hide } = renderChart([PUMP, FAN], ["4", "5"]);
    await waitFor(() => expect(shown().showEmptyState).toBe(true));
    expect(shown().allOutputsHidden).toBe(true);

    hide("5");
    expect(shown().chartRendering).toBe(true);
    await waitFor(() => expect(shownSeries()).toEqual(["Pump"]));
  });

  it("leaves out the channels of a group", async () => {
    renderChart([PUMP, testOutput({ id: 6, name: "Red", parentOutputId: 4 })]);
    await waitFor(() => expect(shownSeries()).toEqual(["Pump"]));
  });
});
