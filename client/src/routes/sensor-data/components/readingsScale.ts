import { getNiceTickValues } from "recharts";

const MARGIN = 0.05;
const TICK_COUNT = 5;

/** The ticks of a y axis whose first and last tick are its limits, which no reading comes close to. */
export function getReadingsTicks(min: number, max: number): number[] {
  const margin = (max - min) * MARGIN || Math.abs(max) * MARGIN || 1;

  return getNiceTickValues([min - margin, max + margin], TICK_COUNT);
}
