import {
  MAX_SEED,
  MAX_VARIATION_MINUTES,
  OutputDrift,
  OutputVariation,
  OutputVariationEvents,
  randomSeed,
} from "@sproot/common/automation/OutputVariation";

/** Checks an untrusted variation. Returns it, with a new seed if it has none, or what is wrong with it. */
export function parseOutputVariation(
  value: unknown,
): { variation: OutputVariation; errors: [] } | { variation: null; errors: string[] } {
  if (!isRecord(value)) {
    return { variation: null, errors: ["Variation must be an object."] };
  }

  const errors: string[] = [];
  const checkWhole = (name: string, number: unknown, min: number, max: number) => {
    const isValid =
      typeof number === "number" && Number.isInteger(number) && number >= min && number <= max;
    if (!isValid) {
      errors.push(`Variation ${name} must be a whole number from ${min} to ${max}.`);
    }
    return isValid;
  };

  const seed = value["seed"] ?? randomSeed();
  checkWhole("seed", seed, 0, MAX_SEED);
  const variation = { seed } as OutputVariation;

  const drift = value["drift"];
  if (drift != null) {
    if (isRecord(drift)) {
      const { amount, everyMinutes } = drift;
      checkWhole("drift amount", amount, 1, 100);
      checkWhole("drift everyMinutes", everyMinutes, 1, MAX_VARIATION_MINUTES);
      variation.drift = { amount, everyMinutes } as OutputDrift;
    } else {
      errors.push("Variation drift must be an object.");
    }
  }

  const events = value["events"];
  if (events != null) {
    if (isRecord(events)) {
      const { change, everyMinutes, minMinutes, maxMinutes } = events;
      if (checkWhole("events change", change, -100, 100) && change === 0) {
        errors.push("Variation events change cannot be 0.");
      }
      const areMinutesValid = [
        checkWhole("events everyMinutes", everyMinutes, 1, MAX_VARIATION_MINUTES),
        checkWhole("events minMinutes", minMinutes, 1, MAX_VARIATION_MINUTES),
        checkWhole("events maxMinutes", maxMinutes, 1, MAX_VARIATION_MINUTES),
      ].every(Boolean);
      variation.events = {
        change,
        everyMinutes,
        minMinutes,
        maxMinutes,
      } as OutputVariationEvents;
      if (areMinutesValid && variation.events.minMinutes > variation.events.maxMinutes) {
        errors.push("Variation events minMinutes cannot be above maxMinutes.");
      }
      if (areMinutesValid && variation.events.maxMinutes > variation.events.everyMinutes) {
        errors.push("Variation events maxMinutes cannot be above everyMinutes.");
      }
    } else {
      errors.push("Variation events must be an object.");
    }
  }

  if (drift == null && events == null) {
    errors.push("Variation needs drift, events or both.");
  }
  return errors.length > 0 ? { variation: null, errors } : { variation, errors: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
