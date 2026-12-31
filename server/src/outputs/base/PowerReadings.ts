import type { OutputPower, OutputPowerValues } from "@sproot/common/outputs/IOutputBase";

export const POWER_READING_HOLD_MS = 30_000;

export const NO_POWER_VALUES: Readonly<OutputPowerValues> = {
  watts: null,
  volts: null,
  amps: null,
};

export type WattsReading = {
  watts: number;
  readAt: Date;
  /** False when the reading may be from before the output was last switched on or off. */
  isSettled: boolean;
};

export class PowerReadings {
  #latest: { values: OutputPowerValues; time: Date } | null = null;
  #latestWatts: { watts: number; readAt: Date } | null = null;
  #samples: OutputPowerValues[] = [];
  #minuteAverage: OutputPowerValues = NO_POWER_VALUES;

  add(values: OutputPowerValues): void {
    const time = new Date();
    this.#latest = { values, time };
    if (values.watts !== null) {
      this.#latestWatts = { watts: values.watts, readAt: time };
    }
    this.#samples.push(values);
  }

  get current(): OutputPower {
    const latest = this.#latest;
    if (!latest || Date.now() - latest.time.getTime() > POWER_READING_HOLD_MS) {
      return { ...NO_POWER_VALUES, isPartial: false, logTime: null };
    }
    return { ...latest.values, isPartial: false, logTime: latest.time.toISOString() };
  }

  /** The latest reading in watts, whatever its age. */
  get latestWatts(): { watts: number; readAt: Date } | null {
    return this.#latestWatts;
  }

  get minuteAverage(): OutputPowerValues {
    return this.#minuteAverage;
  }

  closeMinute(): void {
    const samples = this.#samples;
    this.#samples = [];
    this.#minuteAverage = {
      watts: average(samples.map(({ watts }) => watts)),
      volts: average(samples.map(({ volts }) => volts)),
      amps: average(samples.map(({ amps }) => amps)),
    };
  }
}

function average(values: (number | null)[]): number | null {
  const present = values.filter((value) => value !== null);
  return present.length === 0
    ? null
    : present.reduce((sum, value) => sum + value, 0) / present.length;
}
