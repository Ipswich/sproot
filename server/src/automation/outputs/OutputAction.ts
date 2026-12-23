import { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import {
  evaluateOutputCurve,
  evaluateSensorCurve,
  OutputCurve,
} from "@sproot/common/automation/OutputCurve";
import type { EventTimes } from "@sproot/common/automation/TimeConditionTimePoints";
import type { SensorReadingLookup } from "../SensorReadings";
import { applyOutputRange, OutputRange } from "@sproot/common/automation/OutputRange";
import { applyOutputVariation, OutputVariation } from "@sproot/common/automation/OutputVariation";

/**
 * Maps an automation to an output and the value to set, which is either fixed or follows a curve.
 */
export class OutputAction {
  id: number;
  automationId: number;
  outputId: number;
  value: number | null;
  curve: OutputCurve | null;
  range: OutputRange | null;
  variation: OutputVariation | null;
  precedence: OutputActionPrecedence;
  automationName: string | undefined;

  constructor(data: {
    id: number;
    automationId: number;
    outputId: number;
    value: number | null;
    curve?: OutputCurve | null;
    range?: OutputRange | null;
    variation?: OutputVariation | null;
    precedence: OutputActionPrecedence;
    automationName?: string;
  }) {
    this.id = data.id;
    this.automationId = data.automationId;
    this.outputId = data.outputId;
    this.value = data.value;
    this.curve = data.curve ?? null;
    this.range = data.range ?? null;
    this.variation = data.variation ?? null;
    this.precedence = data.precedence;
    this.automationName = data.automationName;
  }

  /** Whether the value changes without anything else changing. */
  get movesByItself(): boolean {
    return this.curve != null || this.variation != null;
  }

  /**
   * The value this action asks for at `now`, varied and then kept within its range, or undefined while
   * its sensor may still give a first reading. The fallback level of a sensor curve is used as it is.
   * `eventTimes` are those of the same day.
   */
  valueAt(
    now: Date,
    eventTimes?: EventTimes,
    readSensor: SensorReadingLookup = () => null,
  ): number | undefined {
    let level = this.value ?? 0;
    if (this.curve?.input === "sensor") {
      const reading = readSensor(this.curve.sensorId, this.curve.readingType);
      if (reading == null) {
        return reading === null ? this.curve.fallbackLevel : undefined;
      }
      level = evaluateSensorCurve(this.curve, reading);
    } else if (this.curve != null) {
      level = evaluateOutputCurve(this.curve, now, eventTimes);
    }
    return applyOutputRange(applyOutputVariation(level, this.variation, now), this.range);
  }
}
