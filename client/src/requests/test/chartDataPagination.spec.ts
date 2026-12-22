import { describe, expect, it, vi } from "vitest";
import {
  ChartDataResponse,
  fetchFanOutPaginatedChartData,
  fetchPaginatedChartData,
} from "../chartDataPagination";

type TestData = { id: number; statistics: Record<string, (number | null)[]> };
type TestRequest = { cursor?: string; id?: number };
type TestFetch = (request: TestRequest) => Promise<ChartDataResponse<TestData>>;

const T1 = "2026-01-01T00:00:00Z";
const T2 = "2026-01-01T01:00:00Z";
const T3 = "2026-01-01T02:00:00Z";

function page(
  id: number,
  readings: Record<string, number>,
  nextCursor?: string,
): ChartDataResponse<TestData> {
  return {
    xAxis: { field: "time", values: Object.keys(readings) },
    data: { id, statistics: { avg: Object.values(readings) } },
    ...(nextCursor ? { nextCursor } : {}),
  };
}

describe("fetchPaginatedChartData", () => {
  it("follows cursors and merges the pages newest first", async () => {
    const fetchPage = vi
      .fn<TestFetch>()
      .mockResolvedValueOnce(page(1, { [T1]: 10, [T2]: 20 }, "next"))
      .mockResolvedValueOnce(page(1, { [T3]: 30 }));

    const result = await fetchPaginatedChartData(fetchPage, {});

    expect(fetchPage.mock.calls).toEqual([[{}], [{ cursor: "next" }]]);
    expect(result).toEqual({
      data: {
        xAxis: { field: "time", values: [T3, T2, T1] },
        data: [{ id: 1, statistics: { avg: [30, 20, 10] } }],
      },
      error: undefined,
    });
  });

  it("returns only the error when the first page fails", async () => {
    const fetchPage = vi.fn<TestFetch>().mockRejectedValue(new Error("down"));

    expect(await fetchPaginatedChartData(fetchPage, {})).toEqual({
      data: null,
      error: "down",
    });
  });

  it("keeps earlier pages when a later one fails", async () => {
    const fetchPage = vi
      .fn<TestFetch>()
      .mockResolvedValueOnce(page(1, { [T1]: 10 }, "next"))
      .mockRejectedValueOnce(new Error("down"));

    const result = await fetchPaginatedChartData(fetchPage, {});

    expect(result.error).toBe("down");
    expect(result.data?.xAxis.values).toEqual([T1]);
  });

  it("stops after 50 pages when the cursor never ends", async () => {
    const fetchPage = vi
      .fn<TestFetch>()
      .mockResolvedValue(page(1, { [T1]: 10 }, "again"));

    await fetchPaginatedChartData(fetchPage, {});

    expect(fetchPage).toHaveBeenCalledTimes(50);
  });
});

describe("fetchFanOutPaginatedChartData", () => {
  it("requests nothing when there are no ids", async () => {
    const fetchPage = vi.fn<TestFetch>();

    expect(await fetchFanOutPaginatedChartData(fetchPage, {}, [])).toEqual({
      data: null,
      error: undefined,
    });
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("lines the devices up on one axis, with null where one has no reading", async () => {
    const fetchPage = vi.fn<TestFetch>(async ({ id }) =>
      id === 1 ? page(1, { [T1]: 10, [T2]: 20 }) : page(2, { [T2]: 5 }),
    );

    const result = await fetchFanOutPaginatedChartData(fetchPage, {}, [1, 2]);

    expect(result.data).toEqual({
      xAxis: { field: "time", values: [T2, T1] },
      data: [
        { id: 1, statistics: { avg: [20, 10] } },
        { id: 2, statistics: { avg: [5, null] } },
      ],
    });
  });

  it("returns the other devices' data when one fails", async () => {
    const fetchPage = vi.fn<TestFetch>(async ({ id }) => {
      if (id === 1) {
        throw new Error("sensor 1 is gone");
      }
      return page(2, { [T1]: 5 });
    });

    const result = await fetchFanOutPaginatedChartData(fetchPage, {}, [1, 2]);

    expect(result.error).toBe("sensor 1 is gone");
    expect(result.data?.data.map(({ id }) => id)).toEqual([2]);
  });

  it("never runs more requests at once than allowed", async () => {
    let running = 0;
    let mostRunning = 0;
    const fetchPage = vi.fn<TestFetch>(async ({ id }) => {
      running++;
      mostRunning = Math.max(mostRunning, running);
      await Promise.resolve();
      running--;
      return page(id!, { [T1]: 1 });
    });

    await fetchFanOutPaginatedChartData(fetchPage, {}, [1, 2, 3, 4, 5], 2);

    expect(fetchPage).toHaveBeenCalledTimes(5);
    expect(mostRunning).toBe(2);
  });
});
