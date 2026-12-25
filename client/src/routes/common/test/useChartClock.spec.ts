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

const renderClock = (bucketMs = 5 * MINUTE) =>
  renderHook((props) => useChartClock(props.bucketMs), {
    initialProps: { bucketMs },
  });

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
  const { result, rerender } = renderClock(60 * MINUTE);
  act(() => vi.advanceTimersByTime(20 * MINUTE));
  expect(result.current).toEqual(START);

  rerender({ bucketMs: 5 * MINUTE });
  expect(result.current).toEqual(new Date("2026-03-20T10:23:00Z"));
});
