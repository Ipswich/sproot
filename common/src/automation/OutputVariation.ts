const MAX_VARIATION_MINUTES = 24 * 60;
const MAX_SEED = 2 ** 31 - 1;
const MILLISECONDS_PER_MINUTE = 60 * 1000;

/** Wanders up to `amount` percentage points either side of the level, to a new target every `everyMinutes`. */
interface OutputDrift {
  amount: number;
  everyMinutes: number;
}

/**
 * Passing changes such as clouds or gusts: one in every `everyMinutes`, at a random moment, for
 * `minMinutes` to `maxMinutes`. Each changes the level by up to `change` percent of itself.
 */
interface OutputVariationEvents {
  change: number;
  everyMinutes: number;
  minMinutes: number;
  maxMinutes: number;
}

/** Variation that looks random, but is always the same for the same seed and moment. */
interface OutputVariation {
  seed: number;
  drift?: OutputDrift;
  events?: OutputVariationEvents;
}

/** What each random number is for, so that they are independent of each other. */
const STREAM = { drift: 1, eventDuration: 2, eventStart: 3, eventStrength: 4 } as const;

/**
 * Varies a level, in whole percent. It never switches an output: 0 stays 0, and other levels stay
 * above it. Drift is at most the level itself, so it fades in and out with a curve.
 */
function applyOutputVariation(
  level: number,
  variation: OutputVariation | null | undefined,
  now: Date,
): number {
  if (variation == null || level === 0) {
    return level;
  }
  const { seed, drift, events } = variation;
  const minutes = now.getTime() / MILLISECONDS_PER_MINUTE;
  let varied = level;
  if (drift != null) {
    varied += Math.min(drift.amount, level) * driftAt(seed, drift, minutes);
  }
  if (events != null) {
    varied *= 1 + (events.change / 100) * eventStrengthAt(seed, events, minutes);
  }
  return toVariedLevel(varied);
}

function toVariedLevel(level: number): number {
  return Math.min(Math.max(Math.round(level), 1), 100);
}

/** From -1 to 1, moving smoothly from one slot's target to the next. */
function driftAt(seed: number, { everyMinutes }: OutputDrift, minutes: number): number {
  const slot = Math.floor(minutes / everyMinutes);
  const from = randomOf(seed, STREAM.drift, slot) * 2 - 1;
  const to = randomOf(seed, STREAM.drift, slot + 1) * 2 - 1;
  return from + (to - from) * smooth(minutes / everyMinutes - slot);
}

/** From 0 between events to at most 1 during one. An event takes a quarter of its time to come and to go. */
function eventStrengthAt(
  seed: number,
  { everyMinutes, minMinutes, maxMinutes }: OutputVariationEvents,
  minutes: number,
): number {
  const slot = Math.floor(minutes / everyMinutes);
  const duration =
    minMinutes + (maxMinutes - minMinutes) * randomOf(seed, STREAM.eventDuration, slot);
  const start = (everyMinutes - duration) * randomOf(seed, STREAM.eventStart, slot);
  const progress = (minutes - slot * everyMinutes - start) / duration;
  if (progress <= 0 || progress >= 1) {
    return 0;
  }
  const strength = 0.5 + 0.5 * randomOf(seed, STREAM.eventStrength, slot);
  return strength * smooth(Math.min(1, progress * 4, (1 - progress) * 4));
}

function smooth(progress: number): number {
  return (1 - Math.cos(progress * Math.PI)) / 2;
}

/** A number from 0 up to 1 that depends only on its arguments, from the MurmurHash3 finalizer. */
function randomOf(seed: number, stream: number, slot: number): number {
  let hash = mix(seed ^ Math.imul(stream, 0x9e3779b9));
  hash = mix(hash ^ Math.imul(slot, 0x85ebca6b));
  return (hash >>> 0) / 2 ** 32;
}

function mix(value: number): number {
  let hash = value;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return hash ^ (hash >>> 16);
}

function randomSeed(): number {
  return Math.floor(Math.random() * MAX_SEED);
}

export { applyOutputVariation, MAX_SEED, MAX_VARIATION_MINUTES, randomSeed, toVariedLevel };
export type { OutputDrift, OutputVariation, OutputVariationEvents };
