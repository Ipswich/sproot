import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useChartClock } from "../useChartClock";

const MINUTE = 60_000;
const START = new Date("2026-03-20T10:03:00Z");

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
});

const renderClock = (downsample = "5m") =>
  renderHook(
    (props) => useChartClock(props.downsample, "America/Los_Angeles"),
    { initialProps: { downsample } },
  );

it("stays the same until a new bucket can be ready", () => {
  const { result } = renderClock();
  act(() => vi.advanceTimersByTime(2.5 * MINUTE));
  expect(result.current).toEqual(START);

  act(() => vi.advanceTimersByTime(MINUTE));
  expect(result.current.getTime()).toBeGreaterThan(START.getTime());
});

it("catches up when the page is shown again", () => {
  const { result } = renderClock();
  const later = new Date("2026-03-20T18:00:00Z");
  vi.setSystemTime(later);
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  expect(result.current).toEqual(later);
});

it("catches up when the buckets get shorter", () => {
  const { result, rerender } = renderClock("1h");
  act(() => vi.advanceTimersByTime(20 * MINUTE));
  expect(result.current).toEqual(START);

  rerender({ downsample: "5m" });
  expect(result.current).toEqual(new Date("2026-03-20T10:23:00Z"));
});

it("moves on after the server's midnight for days", () => {
  vi.setSystemTime(new Date("2026-03-21T06:59:00Z"));
  const { result } = renderClock("1d");
  const shown = result.current;
  act(() => vi.advanceTimersByTime(1.5 * MINUTE));
  expect(result.current).toEqual(shown);

  act(() => vi.advanceTimersByTime(MINUTE));
  expect(result.current.getTime()).toBeGreaterThan(shown.getTime());
});
