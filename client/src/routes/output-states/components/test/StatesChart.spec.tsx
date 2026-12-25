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
  Fan,
}));

function renderChart(aggregate: "avg" | "count") {
  renderWithProviders(
    <StatesChart
      dataSeries={dataSeries}
      chartSeries={[{ id: 1, name: "Fan", color: "teal" }]}
      chartRendering={false}
      aggregate={aggregate}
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
