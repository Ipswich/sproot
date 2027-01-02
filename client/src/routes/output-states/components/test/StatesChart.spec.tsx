import type { LineChartProps } from "@mantine/charts";
import { screen } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../../test/render";
import StatesChart from "../StatesChart";

const lineChart = vi.hoisted(() => vi.fn<(props: LineChartProps) => null>());
vi.mock("@mantine/charts", () => ({ LineChart: lineChart }));

const LEVELS = [40, 40, 40, 41, 41, 41];
const dataSeries = LEVELS.map((Fan, minute) => ({
  name: `10:0${minute}`,
  rawTimestamp: `2026-03-20T10:0${minute}:00.000Z`,
  endTimestamp: `2026-03-20T10:0${minute + 1}:00.000Z`,
  Fan,
}));

function renderChart(aggregate: "avg" | "count", downsample?: string) {
  renderWithProviders(
    <StatesChart
      dataSeries={dataSeries}
      chartSeries={[{ id: 1, name: "Fan", color: "teal" }]}
      chartRendering={false}
      aggregate={aggregate}
      {...(downsample && { downsample })}
    />,
  );
  return lineChart.mock.lastCall![0];
}

it("smooths the line, but shows the recorded level when hovered", () => {
  const { data, tooltipProps } = renderChart("avg");
  const drawn = data[2]!;
  expect(drawn["Fan"]).not.toBe(40);

  const content = tooltipProps!.content as (props: unknown) => ReactNode;
  renderWithProviders(
    content({
      label: "10:02",
      payload: [
        { name: "Fan", color: "teal", value: drawn["Fan"], payload: drawn },
      ],
    }) as ReactElement,
  );
  expect(screen.getByText("Fan: 40%")).toBeVisible();
});

it("does not smooth counts", () => {
  expect(renderChart("count").data.map(({ Fan }) => Fan)).toEqual(LEVELS);
});

it("heads the tooltip with the start and end of the point", () => {
  const { data, tooltipProps } = renderChart("avg", "1d");
  const content = tooltipProps!.content as (props: unknown) => ReactNode;
  const point = {
    ...data[0]!,
    rawTimestamp: new Date(2026, 2, 8).toISOString(),
    endTimestamp: new Date(2026, 2, 9).toISOString(),
  };
  renderWithProviders(
    content({
      label: "",
      payload: [{ name: "Fan", color: "teal", value: 40, payload: point }],
    }) as ReactElement,
  );
  expect(screen.getByText("3/8 12:00 am - 3/9 12:00 am")).toBeVisible();
});
