import type { DataSeries } from "../../../requests/chartDataTypes";

/** The whole percent that outputs are recorded in. */
const STEP = 1;
const TOLERANCE = STEP / 2;
const STIFFNESS = 1e5;
const PULL = 2;
const ROUNDS = 24;

/**
 * Draws slow changes of outputs as smooth lines, instead of the whole percent steps they are recorded in. A line stays
 * within half a percent of its values. Breaks and changes of more than one percent at once stay as they are.
 */
export function smoothSteps(series: DataSeries, names: string[]): DataSeries {
  const smoothed = series.map((point) => ({ ...point }));
  for (const name of names) {
    const values = series.map((point) => point[name]);
    for (const { start, end } of findSlowStretches(values)) {
      smoothStretch(values.slice(start, end) as number[]).forEach(
        (value, index) => {
          smoothed[start + index]![name] = value;
        },
      );
    }
  }
  return smoothed;
}

/** Splits the values where one is missing and where they change by more than a step at once. */
function findSlowStretches(values: unknown[]) {
  const changeAt = (index: number) => {
    const from = values[index - 1];
    const to = values[index];
    return typeof from === "number" && typeof to === "number"
      ? to - from
      : undefined;
  };
  const isSudden = (index: number) => {
    const change = changeAt(index);
    if (change === undefined) {
      return true;
    }
    // A steady ramp also changes by more than a step, but by as much as next to it.
    return (
      Math.abs(change) > STEP &&
      [changeAt(index - 1), changeAt(index + 1)].some(
        (neighbor) =>
          neighbor !== undefined && Math.abs(change - neighbor) > STEP,
      )
    );
  };

  const stretches: { start: number; end: number }[] = [];
  let start = 0;
  for (let index = 1; index <= values.length; index++) {
    if (index === values.length || isSudden(index)) {
      if (typeof values[start] === "number") {
        stretches.push({ start, end: index });
      }
      start = index;
    }
  }
  return stretches;
}

/** Starts from a nearly straight line, and pulls it harder towards the values that it is still too far from. */
function smoothStretch(values: number[]): number[] {
  if (values.length < 3 || values.every((value) => value === values[0])) {
    return values;
  }
  const weights = values.map(() => 1);
  let line = values;
  for (let round = 0; round < ROUNDS; round++) {
    line = fitLine(values, weights);
    let isWithinTolerance = true;
    line.forEach((value, index) => {
      if (Math.abs(value - values[index]!) > TOLERANCE) {
        weights[index]! *= PULL;
        isWithinTolerance = false;
      }
    });
    if (isWithinTolerance) {
      break;
    }
  }
  return line.map((value, index) => {
    const recorded = values[index]!;
    return Math.min(
      Math.max(value, recorded - TOLERANCE, 0),
      recorded + TOLERANCE,
      100,
    );
  });
}

/**
 * Finds the line that is closest to the weighted values while bending the least (a Whittaker smoother). Its equations
 * only relate each value to the two on either side, so they are solved in one pass forward and one back.
 */
function fitLine(values: number[], weights: number[]): number[] {
  const count = values.length;
  const diagonal = [...weights];
  const next = values.map(() => 0);
  const afterNext = values.map(() => 0);
  for (let index = 0; index < count - 2; index++) {
    diagonal[index]! += STIFFNESS;
    diagonal[index + 1]! += 4 * STIFFNESS;
    diagonal[index + 2]! += STIFFNESS;
    next[index]! -= 2 * STIFFNESS;
    next[index + 1]! -= 2 * STIFFNESS;
    afterNext[index]! += STIFFNESS;
  }

  const line = values.map((value, index) => value * weights[index]!);
  for (let index = 0; index < count; index++) {
    for (const [distance, band] of [
      [1, next],
      [2, afterNext],
    ] as const) {
      if (index + distance >= count) {
        continue;
      }
      const factor = band[index]! / diagonal[index]!;
      diagonal[index + distance]! -= factor * band[index]!;
      if (distance === 1) {
        next[index + 1]! -= factor * afterNext[index]!;
      }
      line[index + distance]! -= factor * line[index]!;
    }
  }
  for (let index = count - 1; index >= 0; index--) {
    line[index] =
      (line[index]! -
        next[index]! * (line[index + 1] ?? 0) -
        afterNext[index]! * (line[index + 2] ?? 0)) /
      diagonal[index]!;
  }
  return line;
}
