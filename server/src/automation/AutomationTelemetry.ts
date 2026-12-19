import { Attributes, context, Span, TimeInput, trace } from "@opentelemetry/api";
import { ConditionGroupType } from "@sproot/automation/ConditionTypes";
import { IConditionProperties } from "@sproot/automation/IConditionProperties";
import { recordSpanFailure, SPROOT_SCOPE_NAME } from "../telemetry/Streams";
import {
  AUTOMATION_CONDITION_EVENT,
  AUTOMATION_EVALUATION_SPAN,
  AUTOMATION_STATE_CHANGE_SPAN,
} from "../telemetry/Spans";
import type { Automation } from "./Automation";

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

type ConditionResults = Record<
  ConditionGroupType,
  { condition: IConditionProperties; result: boolean }[]
>;

/** An automation whose conditions became met or unmet in one evaluation pass. */
export type AutomationStateChange = {
  automation: Automation;
  conditions: ConditionResults;
  startTime: TimeInput;
  endTime: TimeInput;
};

/** The current time in epoch milliseconds, with sub-millisecond precision, for span timestamps. */
export function epochMilliseconds(): number {
  return performance.timeOrigin + performance.now();
}

function namesOfSetBits(bitmask: number, names: string[]): string[] {
  return names.filter((_name, bit) => (bitmask & (1 << bit)) !== 0);
}

function comparisonAttributes(
  condition: Extract<IConditionProperties, { kind: "sensor" | "output" }>,
  observedValue: number | null,
): Attributes {
  return {
    "sproot.condition.operator": condition.operator,
    "sproot.condition.comparison_value": condition.comparisonValue,
    ...(condition.comparisonLookback != null
      ? { "sproot.condition.lookback_minutes": condition.comparisonLookback }
      : {}),
    ...(observedValue != null ? { "sproot.condition.observed_value": observedValue } : {}),
  };
}

function kindAttributes(condition: IConditionProperties, observedValue: number | null): Attributes {
  switch (condition.kind) {
    case "sensor":
      return {
        "sproot.sensor.id": condition.sensorId,
        "sproot.sensor.reading_type": condition.readingType,
        ...comparisonAttributes(condition, observedValue),
      };
    case "output":
      return {
        "sproot.output.id": condition.outputId,
        ...comparisonAttributes(condition, observedValue),
      };
    case "time":
      return Object.fromEntries(
        Object.entries({
          "sproot.condition.start_time": condition.startTime,
          "sproot.condition.end_time": condition.endTime,
          "sproot.condition.repeat_interval_minutes": condition.repeatInterval,
          "sproot.condition.repeat_duration_minutes": condition.repeatDuration,
        }).filter(([, value]) => value != null),
      ) as Attributes;
    case "weekday":
      return { "sproot.condition.weekdays": namesOfSetBits(condition.weekdays, WEEKDAYS) };
    case "month":
      return { "sproot.condition.months": namesOfSetBits(condition.months, MONTHS) };
    case "dateRange":
      return {
        "sproot.condition.start_month": condition.startMonth,
        "sproot.condition.start_date": condition.startDate,
        "sproot.condition.end_month": condition.endMonth,
        "sproot.condition.end_date": condition.endDate,
      };
  }
}

/** Attributes of one condition's result: what it compared, with what, and whether it passed. */
export function conditionAttributes(
  group: ConditionGroupType,
  condition: IConditionProperties,
  passed: boolean,
  observedValue: number | null,
): Attributes {
  return {
    "sproot.condition.id": condition.id,
    "sproot.condition.kind": condition.kind,
    "sproot.condition.group": group,
    "sproot.condition.passed": passed,
    ...kindAttributes(condition, observedValue),
  };
}

function recordStateChangeSpan(change: AutomationStateChange): void {
  const { automation } = change;
  const span = trace.getTracer(SPROOT_SCOPE_NAME).startSpan(AUTOMATION_STATE_CHANGE_SPAN, {
    startTime: change.startTime,
    attributes: {
      "sproot.automation.id": automation.id,
      "sproot.automation.name": automation.name,
      "sproot.automation.operator": automation.operator,
      "sproot.automation.met": automation.isTriggered,
    },
  });
  for (const group of ["allOf", "anyOf", "oneOf"] as const) {
    for (const { condition, result } of change.conditions[group]) {
      span.addEvent(
        AUTOMATION_CONDITION_EVENT,
        conditionAttributes(
          group,
          condition,
          result,
          automation.conditions.observedValueOf(condition),
        ),
        change.endTime,
      );
    }
  }
  span.end(change.endTime);
}

/**
 * Records an evaluation pass in which automations became met or unmet, as a span with a child per
 * changed automation, and runs `fn` inside it so the actions that follow join the same trace.
 * The span is a child of the active span, or the root of a new trace when none is active.
 */
export async function withAutomationStateChangesAsync<T>(
  startTime: TimeInput,
  evaluatedCount: number,
  changes: AutomationStateChange[],
  fn: () => Promise<T>,
): Promise<T> {
  const span: Span = trace.getTracer(SPROOT_SCOPE_NAME).startSpan(AUTOMATION_EVALUATION_SPAN, {
    startTime,
    attributes: {
      "sproot.automations.evaluated": evaluatedCount,
      "sproot.automations.changed": changes.length,
      "sproot.automation.ids": changes.map((change) => change.automation.id),
    },
  });
  const spanContext = trace.setSpan(context.active(), span);
  try {
    context.with(spanContext, () => changes.forEach(recordStateChangeSpan));
    return await context.with(spanContext, fn);
  } catch (error) {
    recordSpanFailure(span, error);
    throw error;
  } finally {
    span.end();
  }
}
