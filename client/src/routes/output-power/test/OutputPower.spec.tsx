import type { BarChartProps, LineChartProps } from "@mantine/charts";
import type { Output } from "@sproot/common/api/v2/Schemas";
import { screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AUTHENTICATION_OFF } from "../../../test/sessions";
import { advance } from "../../../test/chartData";
import { testOutput } from "../../../test/outputs";
import { renderWithProviders } from "../../../test/render";
import OutputPower from "../OutputPower";

const barChart = vi.hoisted(() => vi.fn<(props: BarChartProps) => null>());
const lineChart = vi.hoisted(() => vi.fn<(props: LineChartProps) => null>());
vi.mock("@mantine/charts", () => ({
  BarChart: barChart,
  LineChart: lineChart,
}));

const power = (watts: number | null, isPartial = false) => ({
  watts,
  volts: watts === null ? null : 120,
  amps: watts === null ? null : watts / 120,
  isPartial,
  logTime: null,
});

const OUTPUTS = [
  testOutput({
    id: 1,
    name: "Lights",
    color: "red",
    power: { ...power(90, true), volts: null, amps: null },
  }),
  testOutput({
    id: 2,
    name: "Left",
    color: "blue",
    parentOutputId: 1,
    power: power(60),
  }),
  testOutput({
    id: 3,
    name: "Right",
    color: "green",
    parentOutputId: 1,
    power: power(30),
  }),
  testOutput({ id: 4, name: "Clip", parentOutputId: 1 }),
  testOutput({ id: 5, name: "Pump", power: power(null) }),
  testOutput({ id: 6, name: "Heater" }),
];

/** Answers every history request with one value of 1.5, two hours ago. */
function stubHistory(outputs: Output[]) {
  const requests: URL[] = [];
  const hour = 60 * 60_000;
  const time = new Date(
    Math.floor(Date.now() / hour) * hour - 2 * hour,
  ).toISOString();
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      const id = /outputs\/(\d+)\/data/.exec(url.pathname)?.[1];
      if (id === undefined) {
        const data = url.pathname.endsWith("/outputs") ? outputs : [];
        return Response.json({ content: { data } });
      }
      requests.push(url);
      return Response.json({
        content: {
          xAxis: { field: "logTime", values: [time] },
          data: {
            id: Number(id),
            name: "",
            units: "",
            statistics: { [url.searchParams.get("aggregates")!]: [1.5] },
          },
        },
      });
    }),
  );
  return requests;
}

const requested = (requests: URL[], metric: string) =>
  requests
    .filter(({ searchParams }) => searchParams.get("metric") === metric)
    .map(({ pathname }) => Number(pathname.split("/").at(-2)))
    .sort();

const listed = () =>
  screen
    .getAllByLabelText(/^Move /)
    .map((handle) => handle.getAttribute("aria-label")!.replace("Move ", ""));

describe("OutputPower", () => {
  let requests: URL[];
  const user = userEvent.setup();

  beforeEach(async () => {
    barChart.mockReturnValue(null);
    lineChart.mockReturnValue(null);
    requests = stubHistory(OUTPUTS);
    renderWithProviders(<OutputPower />);
    await screen.findByText("90.0 W");
    await waitFor(() => expect(lineChart).toHaveBeenCalled());
  });

  it("lists only metered outputs, with their power", () => {
    expect(listed()).toEqual(["Lights", "Pump"]);
    expect(screen.getByText("–")).toBeVisible();
    expect(screen.getAllByText("Partial")).toHaveLength(1);
    expect(requested(requests, "watts")).toEqual([1, 5]);
  });

  it("lists the children of a group for the current", async () => {
    await user.click(screen.getByRole("radio", { name: "Current" }));
    expect(await screen.findByText("0.50 A")).toBeVisible();
    expect(listed()).toEqual(["Left", "Right", "Pump"]);
    expect(screen.queryByText("Partial")).toBeNull();
  });

  it("stacks the energy of the listed outputs, with a group as one of them", async () => {
    await user.click(screen.getByRole("radio", { name: "Energy" }));
    expect(await screen.findAllByText("1.50 kWh")).toHaveLength(2);
    expect(listed()).toEqual(["Lights", "Pump"]);
    expect(requested(requests, "energy")).toEqual([1, 5]);

    const { series, type } = barChart.mock.lastCall![0];
    expect(type).toBe("stacked");
    expect(series.map(({ color }) => color)).toEqual(["red", "teal"]);

    await user.click(screen.getByRole("button", { name: "Show Lights" }));
    await waitFor(() =>
      expect(barChart.mock.lastCall![0].series).toHaveLength(1),
    );
    expect(screen.getAllByText("1.50 kWh")).toHaveLength(2);
  });

  it("shows the energy of as many whole hours as the interval has", async () => {
    await user.click(screen.getByRole("radio", { name: "Energy" }));
    await waitFor(() => expect(barChart).toHaveBeenCalled());

    const hour = 60 * 60_000;
    const { searchParams } = requests.find(
      (url) => url.searchParams.get("metric") === "energy",
    )!;
    const [start, lastHour] = ["timeRange.start", "timeRange.end"].map((name) =>
      new Date(searchParams.get(name)!).getTime(),
    );
    expect(start! % hour).toBe(0);
    expect(lastHour! - start!).toBe(23 * hour);

    const { data } = barChart.mock.lastCall![0];
    expect(data).toHaveLength(24);
    expect(data[0]!["start"]).toBe(start);
    expect(data.at(-1)!["start"]).toBe(lastHour);
  });

  it("totals the shown outputs in the tooltip of the energy", async () => {
    await user.click(screen.getByRole("radio", { name: "Energy" }));
    await waitFor(() => expect(barChart).toHaveBeenCalled());
    const showTooltip = () => {
      const { data, tooltipProps } = barChart.mock.lastCall![0];
      const payload = data
        .filter((point) => point["output-1"] !== undefined)
        .map((point) => ({ payload: point }));
      const content = tooltipProps!.content as unknown as (props: {
        payload: typeof payload;
      }) => ReactElement;
      return renderWithProviders(content({ payload }));
    };
    const tooltip = showTooltip();
    expect(tooltip.getByText("Lights: 1.50 kWh")).toBeVisible();
    expect(tooltip.getByText("Total: 3.00 kWh")).toBeVisible();
    tooltip.unmount();

    await user.click(screen.getByRole("button", { name: "Show Pump" }));
    await waitFor(() =>
      expect(barChart.mock.lastCall![0].series).toHaveLength(1),
    );
    expect(showTooltip().queryByText(/^Total/)).toBeNull();
  });

  it("only offers the statistics that a metric has", async () => {
    await user.click(screen.getByRole("combobox", { name: "Statistic" }));
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent),
    ).toEqual(["Average", "Minimum", "Maximum"]);
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("radio", { name: "Energy" }));
    const statistic = screen.getByRole("combobox", { name: "Statistic" });
    expect(statistic).toHaveValue("Sum");
    expect(statistic).toBeDisabled();
  });
});

it("loads the days of a zone off the hour again once an hour", async () => {
  vi.useFakeTimers({
    now: new Date("2026-03-20T10:02:00Z"),
    shouldAdvanceTime: true,
  });
  try {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    barChart.mockReturnValue(null);
    lineChart.mockReturnValue(null);
    const requests = stubHistory(OUTPUTS);
    renderWithProviders(<OutputPower />, {
      ...AUTHENTICATION_OFF,
      timeZone: "Asia/Kolkata",
    });
    await user.click(await screen.findByRole("radio", { name: "Energy" }));
    await user.click(screen.getByRole("combobox", { name: "Resolution" }));
    await user.click(await screen.findByRole("option", { name: "1 day" }));
    await waitFor(() =>
      expect(requests.at(-1)!.searchParams.get("downsample")).toBe("5m"),
    );
    const ends = () =>
      new Set(
        requests
          .filter(({ searchParams }) => searchParams.get("downsample") === "5m")
          .map(({ searchParams }) => searchParams.get("timeRange.end")),
      );

    await advance(50 * 60_000);
    expect(ends().size).toBe(1);
    await advance(15 * 60_000);
    expect(ends().size).toBe(2);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["America/Los_Angeles", "1h"],
  ["Asia/Kolkata", "5m"],
])("adds up the days of %s from values of %s", async (timeZone, expected) => {
  const user = userEvent.setup();
  barChart.mockReturnValue(null);
  lineChart.mockReturnValue(null);
  const requests = stubHistory(OUTPUTS);
  renderWithProviders(<OutputPower />, { ...AUTHENTICATION_OFF, timeZone });
  await user.click(await screen.findByRole("radio", { name: "Energy" }));
  await user.click(screen.getByRole("combobox", { name: "Resolution" }));
  await user.click(await screen.findByRole("option", { name: "1 day" }));

  await waitFor(() =>
    expect(requests.at(-1)!.searchParams.get("downsample")).toBe(expected),
  );
  await waitFor(() =>
    expect(barChart.mock.lastCall![0].data.length).toBeLessThanOrEqual(2),
  );
});
