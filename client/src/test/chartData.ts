import { act } from "@testing-library/react";
import { vi } from "vitest";

/** The time that tests of charts start at. */
export const CHART_NOW = new Date("2026-03-20T10:03:00Z");

interface ChartApiOptions {
  /** Answers each path relative to `/api/v2` that is not chart data. */
  responses: Record<string, unknown>;
  units: string;
}

/**
 * Stubs `fetch` with chart data that has one point, of value 40, at the end of the requested range. `failing` holds
 * the paths that fail, `requests` the chart data requests made, and `averages.until` the last bucket that is ready.
 */
export function stubChartApi({ responses, units }: ChartApiOptions) {
  const failing = new Set<string>();
  const averages: { until?: string } = {};
  const requests: { path: string; end: string }[] = [];

  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace("/api/v2", "");
      if (path in responses) {
        return Response.json({ content: { data: responses[path] } });
      }

      const end = url.searchParams.get("timeRange.end")!;
      requests.push({ path, end });
      if (failing.has(path)) {
        return Response.json({}, { status: 503 });
      }
      const last =
        averages.until && averages.until < end ? averages.until : end;
      const id = Number(path.split("/")[2]);
      return Response.json({
        content: {
          xAxis: { field: "time", values: [last] },
          data: { id, name: "", units, statistics: { avg: [40] } },
        },
      });
    }),
  );

  return { averages, failing, requests };
}

export const advance = (milliseconds: number) =>
  act(() => vi.advanceTimersByTimeAsync(milliseconds));
