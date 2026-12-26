import type { CSSProperties } from "react";
import type { ChartSeries } from "../../requests/chartDataTypes";

/** The styles for an element around a chart that make some of its lines stand out from the others. */
export function highlightLines(ids: number[]): CSSProperties {
  return ids.length === 0
    ? {}
    : Object.fromEntries([
        ["--chart-lines-opacity", 0.15],
        ...ids.flatMap((id) => [
          [`--chart-line-${id}-opacity`, 1],
          [`--chart-line-${id}-width`, 3],
        ]),
      ]);
}

/** The style of a chart's line that lets `highlightLines` change it without drawing the chart again. */
export function lineStyle(series: ChartSeries[], name: string): CSSProperties {
  const id = series.find((line) => line.name === name)?.id;
  return {
    strokeOpacity: `var(--chart-line-${id}-opacity, var(--chart-lines-opacity, 1))`,
    strokeWidth: `var(--chart-line-${id}-width, 2)`,
    transition: "stroke-opacity 120ms",
  };
}
