import type { LineChartProps } from "@mantine/charts";
import type { ReactElement } from "react";
import { expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import StatesChart from "../../output-states/components/StatesChart";
import ReadingsChart from "../../sensor-data/components/ReadingsChart";

const lineChart = vi.hoisted(() => vi.fn<(props: LineChartProps) => null>());
vi.mock("@mantine/charts", () => ({ LineChart: lineChart }));

const DATA = {
  dataSeries: [{ name: "a", Pump: 1 }, { name: "b" }, { name: "c", Pump: 3 }],
  chartSeries: [{ id: 1, name: "Pump", color: "teal" }],
  chartRendering: false,
};

it.each<[string, ReactElement]>([
  ["outputs", <StatesChart key="outputs" {...DATA} />],
  [
    "readings",
    <ReadingsChart key="readings" {...DATA} readingType="voltage" />,
  ],
])("breaks the lines of the %s chart where data is missing", (_, element) => {
  renderWithProviders(element);
  const props = lineChart.mock.lastCall![0];
  expect(props.connectNulls).toBe(false);
  expect(props.data[1]).toEqual({ name: "b" });
});
